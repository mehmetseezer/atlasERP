/** Proje · Projeler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateProject,
  DeleteProject,
  GetProject,
  ListProjectBudgets,
  UpdateProject,
  StartProject,
  HoldProject,
  CloseProject,
  CancelProject,
  ProjectMachine,
  ProjectBillingTypeOptions,
  ProjectPrivacyOptions,
  ProjectCurrencyCodeOptions,
  ListProjectLinkChoices,
  GetProjectCustomFields,
  ProjectPanel,
  PageProjects,
  type ProjectDto,
  type ProjectInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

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
const statusLabel = (id: string) => ProjectMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'start': StartProject,
  'hold': HoldProject,
  'close': CloseProject,
  'cancel': CancelProject,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ProjectDto) {
  const allowed = await Promise.all(ProjectMachine.transitions.map((t) => ctx.can(`project.project.${t.id}`)))
  return {
    steps: processSteps(ProjectMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ProjectMachine, record.status) },
    actions: ProjectMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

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
  return respond.view('project::projects/index', {
    canCreate,
    views: projectViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(contactsPartnerChoices, d.partnerId), optionLabel(ProjectBillingTypeOptions, d.billingType), optionLabel(baseUserChoices, d.managerUserId), optionLabel(ProjectPrivacyOptions, d.privacy), statusLabel(d.status)],
      tone: stateTone(ProjectMachine, d.status),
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

const decimal = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 2 }))
const amount = (v: string, currency: string) => `${Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
const meter = (percent: number, alert: number) => ({ value: percent, variant: percent >= 100 ? 'danger' : alert && percent >= alert ? 'warning' : 'primary' })

/** Bütçe takibi: kullanılan süre ve maliyet, faturalanan ve faturalanmayı bekleyen tutar */
async function figures(ctx: HttpRequestContext, record: ProjectDto) {
  const [b] = await ctx.queries.ask(ListProjectBudgets, { projectId: record.id })
  if (!b) return []
  const billing = record.billingType === 'time_material'
  return [
    { label: __('Onaylı süre'), value: `${decimal(b.usedHours)} saat`, ...(b.hoursPercent !== null ? { sub: __('Bütçe {budgetHours} saat · %{hoursPercent}', { budgetHours: decimal(b.budgetHours), hoursPercent: b.hoursPercent }), meter: meter(b.hoursPercent, b.alertPercent) } : { sub: Number(b.pendingHours) ? `${decimal(b.pendingHours)} saat onayda` : '' }) },
    ...(b.cost !== null
      ? [{ label: __('Maliyet'), value: amount(b.cost, b.currencyCode), ...(b.amountPercent !== null ? { sub: __('Bütçe {currencyCode} · %{amountPercent}', { currencyCode: amount(b.budgetAmount!, b.currencyCode), amountPercent: b.amountPercent }), meter: meter(b.amountPercent, b.alertPercent) } : {}) }]
      : []),
    ...(billing ? [{ label: __('Fatura bekleyen'), value: amount(b.unbilledAmount, b.currencyCode), sub: __('Faturalanan {currencyCode}', { currencyCode: amount(b.invoicedAmount, b.currencyCode) }) }] : []),
  ]
}

/** Kayıttan açılan işler, izne göre */
async function related(ctx: HttpRequestContext, record: ProjectDto) {
  const [task, tasks, member, bill] = await Promise.all([ctx.can('project.task.create'), ctx.can('project.task.read'), ctx.can('project.member.create'), ctx.can('project.timesheet.invoice')])
  const open = record.status !== 'done' && record.status !== 'cancelled'
  const q = `?projectId=${record.id}`
  return [
    ...(task && open ? [{ text: __('Yeni görev'), icon: 'ti ti-checklist', href: ctx.url('tasks.new') + q }] : []),
    ...(tasks ? [{ text: __('Görev panosu'), icon: 'ti ti-layout-kanban', href: ctx.url('tasks.board') + q }] : []),
    ...(member && open ? [{ text: __('Ekibe ekle'), icon: 'ti ti-user-plus', href: ctx.url('members.new') + q }] : []),
    ...(bill && record.billingType === 'time_material' ? [{ text: __('Zamanı faturala'), icon: 'ti ti-file-invoice', href: ctx.url('billing.index') + q }] : []),
  ]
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
  const open = !record || (ProjectMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(ProjectPanel, { projectId: record.id, status: record.status }) : []
  return respond.view(
    'project::projects/form',
    {
      record: record ?? null,
      figs: record ? await figures(ctx, record) : [],
      related: record ? await related(ctx, record) : [],
      title: record ? record.name : __('Yeni proje'),
      number: record ? record.code : '',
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
      ...flow,
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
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

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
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

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetProject, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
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
