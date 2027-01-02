/** Müşteri ilişkileri · Aktiviteler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateActivity,
  DeleteActivity,
  GetActivity,
  UpdateActivity,
  CompleteActivity,
  ActivityMachine,
  ActivityKindOptions,
  ListOpportunities,
  ListLeads,
  ListActivityLinkChoices,
  GetActivityCustomFields,
  PageActivities,
  type ActivityDto,
  type ActivityInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'activities'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.activity.create'), ctx.can('crm.activity.update'), ctx.can('crm.activity.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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

const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListActivityLinkChoices, { source: 'baseUser' }))
const opportunityOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListOpportunities, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const leadOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLeads, {})).map((d) => ({ value: d.id, label: [d.number, d.title].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => ActivityMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'complete': CompleteActivity,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ActivityDto) {
  const allowed = await Promise.all(ActivityMachine.transitions.map((t) => ctx.can(`crm.activity.${t.id}`)))
  return {
    steps: processSteps(ActivityMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ActivityMachine, record.status) },
    actions: ActivityMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('crm.activity.report'), ctx.can('crm.activity.export')])
  return [
    ...(canReport ? [{ text: __('Aktivite raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function activityViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'calendar', text: __('Takvim'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const activityMine = <T extends { readonly ownerId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.ownerId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetActivityCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetActivityCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, baseUserChoices, opportunityChoices, leadChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    baseUserOptions(ctx),
    opportunityOptions(ctx),
    leadOptions(ctx),
  ])
  const fields = [
    { value: 'subject', label: __('Konu') },
    { value: 'ownerId', label: __('Sahip'), options: baseUserChoices },
    { value: 'opportunityId', label: __('Fırsat'), options: opportunityChoices },
    { value: 'leadId', label: __('Aday'), options: leadChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageActivities, { grid })
  return respond.view('crm::activities/index', {
    canCreate,
    views: activityViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(ActivityKindOptions, d.kind), d.subject, [dmy(d.dueOn), d.dueTime].filter(Boolean).join(' '), optionLabel(baseUserChoices, d.ownerId), optionLabel(opportunityChoices, d.opportunityId), optionLabel(leadChoices, d.leadId), statusLabel(d.status)],
      tone: stateTone(ActivityMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  kind: string
  subject: string
  dueOn: string
  dueTime: string
  ownerId: string
  opportunityId: string
  leadId: string
  durationMin: string
  outcome: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: ActivityDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [baseUserChoices, opportunityChoices, leadChoices] = await Promise.all([baseUserOptions(ctx), opportunityOptions(ctx), leadOptions(ctx)])
  const open = !record || record.status === ActivityMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'crm::activities/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni aktivite'),
      number: record ? record.subject : '',
      values,
      options: {
        kind: ActivityKindOptions,
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
        opportunityId: withCurrent(opportunityChoices, values.opportunityId),
        leadId: withCurrent(leadChoices, values.leadId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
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

const valuesOf = (d: ActivityDto): Values => ({
  kind: d.kind ?? '',
  subject: d.subject,
  dueOn: d.dueOn ?? '',
  dueTime: d.dueTime,
  ownerId: d.ownerId ?? '',
  opportunityId: d.opportunityId ?? '',
  leadId: d.leadId ?? '',
  durationMin: d.durationMin === null ? '' : String(d.durationMin),
  outcome: d.outcome,
})

const read = (ctx: HttpRequestContext): Values => ({
  kind: str(ctx.body.kind),
  subject: str(ctx.body.subject),
  dueOn: str(ctx.body.dueOn),
  dueTime: str(ctx.body.dueTime),
  ownerId: str(ctx.body.ownerId),
  opportunityId: str(ctx.body.opportunityId),
  leadId: str(ctx.body.leadId),
  durationMin: str(ctx.body.durationMin),
  outcome: str(ctx.body.outcome),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.kind ? { kind: v.kind } : {}),
    subject: v.subject,
    ...(v.dueOn ? { dueOn: v.dueOn } : {}),
    dueTime: v.dueTime,
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.opportunityId ? { opportunityId: v.opportunityId } : {}),
    ...(v.leadId ? { leadId: v.leadId } : {}),
    ...(v.durationMin ? { durationMin: Number(v.durationMin) } : {}),
    outcome: v.outcome,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as ActivityInput

/** Yeni kayıt formunda dolu gelen değerler; aday ve fırsat sayfasından gelen bağlantı kaydı da seçer */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  leadId: str(ctx.query.leadId),
  opportunityId: str(ctx.query.opportunityId),
  dueOn: localDate(new Date()),
  ownerId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateActivity, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateActivity, {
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
  const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
  return respond.view('crm::activities/delete', {
    record,
    title: record.subject,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteActivity, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
