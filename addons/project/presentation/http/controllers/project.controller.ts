/** Proje · Projeler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateProject,
  DeleteProject,
  GetProject,
  ListProjectHealth,
  UpdateProject,
  ProjectMachine,
  ProjectBillingTypeOptions,
  ProjectPrivacyOptions,
  ProjectCurrencyCodeOptions,
  ListProjectLinkChoices,
  GetProjectCustomFields,
  PageProjects,
  type ProjectDto,
  type ProjectInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { isOpen, projectHead, statusLabel } from '../project-head.ts'
import { healthBadge } from '../signals.ts'
import { dmy } from '../time-view.ts'

const PREFIX = 'projects'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.project.create'), ctx.can('project.project.update'), ctx.can('project.project.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListProjectLinkChoices, { source: 'contactsPartner' }))
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListProjectLinkChoices, { source: 'baseUser' }))
const baseTaxOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListProjectLinkChoices, { source: 'baseTax' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('project.project.report'), ctx.can('project.project.export')])
  return [
    ...(canReport ? [{ text: __('Proje raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function projectViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Proje panosu'), icon: 'ti ti-layout-kanban' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    { text: __('Proje takvimi'), icon: 'ti ti-timeline', href: ctx.url('gantt.index') },
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const projectMine = <T extends { readonly managerUserId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.managerUserId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetProjectCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetProjectCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, contactsPartnerChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    contactsPartnerOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Proje kodu') },
    { value: 'name', label: __('Proje adı') },
    { value: 'partnerId', label: __('Müşteri'), options: contactsPartnerChoices },
    { value: 'managerUserId', label: __('Proje yöneticisi'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageProjects, { grid })
  const health = new Map((await ctx.queries.ask(ListProjectHealth, { ids: page.rows.map((d) => d.id) })).map((h) => [h.projectId, h]))
  const today = localDate(new Date())
  return respond.view('project::projects/index', {
    canCreate,
    views: projectViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(contactsPartnerChoices, d.partnerId), optionLabel(ProjectBillingTypeOptions, d.billingType), optionLabel(baseUserChoices, d.managerUserId), dmy(d.endDate), statusLabel(d.status)],
      tone: stateTone(ProjectMachine, d.status),
      late: isOpen(d) && !!d.endDate && d.endDate < today,
      progress: health.get(d.id)?.progressPercent ?? null,
      health: healthBadge(d, health.get(d.id)),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  partnerId: string
  billingType: string
  managerUserId: string
  privacy: string
  startDate: string
  endDate: string
  budgetHours: string
  budgetAmount: string
  contractAmount: string
  currencyCode: string
  hourlyRate: string
  taxId: string
  description: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: ProjectDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices, baseUserChoices, baseTaxChoices] = await Promise.all([contactsPartnerOptions(ctx), baseUserOptions(ctx), baseTaxOptions(ctx)])
  const open = !record || isOpen(record)
  const shared = record ? await projectHead(ctx, record, 'details') : null
  return respond.view(
    'project::projects/form',
    {
      record: record ?? null,
      head: shared?.head ?? null,
      values,
      options: {
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        billingType: ProjectBillingTypeOptions,
        managerUserId: withCurrent(withMe(ctx, baseUserChoices), values.managerUserId),
        privacy: ProjectPrivacyOptions,
        currencyCode: ProjectCurrencyCodeOptions,
        taxId: withCurrent(baseTaxChoices, values.taxId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { salesOrderRef: record.salesOrderRef } : {},
      deletable: !!record && canDelete && record.status === ProjectMachine.initial,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        back: record ? ctx.url(`${PREFIX}.show`, { id: record.id }) : ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: ProjectDto): Values => ({
  code: d.code,
  name: d.name,
  partnerId: d.partnerId ?? '',
  billingType: d.billingType ?? '',
  managerUserId: d.managerUserId ?? '',
  privacy: d.privacy ?? '',
  startDate: d.startDate ?? '',
  endDate: d.endDate ?? '',
  budgetHours: d.budgetHours ?? '',
  budgetAmount: d.budgetAmount ?? '',
  contractAmount: d.contractAmount ?? '',
  currencyCode: d.currencyCode ?? '',
  hourlyRate: d.hourlyRate ?? '',
  taxId: d.taxId ?? '',
  description: d.description,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  partnerId: str(ctx.body.partnerId),
  billingType: str(ctx.body.billingType),
  managerUserId: str(ctx.body.managerUserId),
  privacy: str(ctx.body.privacy),
  startDate: str(ctx.body.startDate),
  endDate: str(ctx.body.endDate),
  budgetHours: str(ctx.body.budgetHours),
  budgetAmount: str(ctx.body.budgetAmount),
  contractAmount: str(ctx.body.contractAmount),
  currencyCode: str(ctx.body.currencyCode),
  hourlyRate: str(ctx.body.hourlyRate),
  taxId: str(ctx.body.taxId),
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.partnerId ? { partnerId: v.partnerId } : {}),
    ...(v.billingType ? { billingType: v.billingType } : {}),
    ...(v.managerUserId ? { managerUserId: v.managerUserId } : {}),
    ...(v.privacy ? { privacy: v.privacy } : {}),
    ...(v.startDate ? { startDate: v.startDate } : {}),
    ...(v.endDate ? { endDate: v.endDate } : {}),
    ...(v.budgetHours ? { budgetHours: v.budgetHours } : {}),
    ...(v.budgetAmount ? { budgetAmount: v.budgetAmount } : {}),
    ...(v.contractAmount ? { contractAmount: v.contractAmount } : {}),
    ...(v.currencyCode ? { currencyCode: v.currencyCode } : {}),
    ...(v.hourlyRate ? { hourlyRate: v.hourlyRate } : {}),
    ...(v.taxId ? { taxId: v.taxId } : {}),
    description: v.description,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as ProjectInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  billingType: 'time_material',
  managerUserId: ctx.userId ?? '',
  privacy: 'team',
  startDate: localDate(new Date()),
  currencyCode: 'TRY',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateProject, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

/** Projenin bilgi formu; genel bakış ve işin sekmeleri hub.controller.ts'tedir. */
export async function details(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateProject, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
  return respond.view('project::projects/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteProject, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
