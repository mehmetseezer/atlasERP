/** Müşteri ilişkileri · Aktiviteler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateActivity,
  DeleteActivity,
  GetActivity,
  ListActivities,
  UpdateActivity,
  CompleteActivity,
  ActivityMachine,
  ActivityKindOptions,
  ListOpportunities,
  ListLeads,
  ListActivityLinkChoices,
  type ActivityDto,
  type ActivityInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'activities'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.activity.create'), ctx.can('crm.activity.update'), ctx.can('crm.activity.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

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
  const index = ActivityMachine.states.findIndex((st) => st.id === record.status)
  const allowed = await Promise.all(ActivityMachine.transitions.map((t) => ctx.can(`crm.activity.${t.id}`)))
  return {
    steps: ActivityMachine.states.map((st, i) => ({
      label: st.label,
      state: i < index ? 'done' : i === index ? 'current' : 'todo',
    })),
    badge: { text: statusLabel(record.status), variant: record.status === ActivityMachine.initial ? 'info' : 'neutral' },
    actions: ActivityMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : `Bu durumda yapılamaz (şu an: ${statusLabel(record.status)})`,
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('crm.activity.report'), ctx.can('crm.activity.export')])
  return [
    ...(canReport ? [{ text: 'Aktivite raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], reports, baseUserChoices, opportunityChoices, leadChoices] = await Promise.all([
    ctx.queries.ask(ListActivities, {}),
    can(ctx),
    outputs(ctx),
    baseUserOptions(ctx),
    opportunityOptions(ctx),
    leadOptions(ctx),
  ])
  return respond.view('crm::activities/index', {
    canCreate,
    reports,
    rows: rows.map((d) => ({
      id: d.id,
      cells: [optionLabel(ActivityKindOptions, d.kind), d.subject, dmy(d.dueOn), optionLabel(baseUserChoices, d.ownerId), optionLabel(opportunityChoices, d.opportunityId), optionLabel(leadChoices, d.leadId), statusLabel(d.status)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  kind: string
  subject: string
  dueOn: string
  ownerId: string
  opportunityId: string
  leadId: string
  durationMin: string
  outcome: string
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
      title: record ? record.subject : 'Yeni aktivite',
      number: record ? record.subject : '',
      values,
      options: {
        kind: ActivityKindOptions,
        ownerId: withCurrent(baseUserChoices, values.ownerId),
        opportunityId: withCurrent(opportunityChoices, values.opportunityId),
        leadId: withCurrent(leadChoices, values.leadId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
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
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.opportunityId ? { opportunityId: v.opportunityId } : {}),
    ...(v.leadId ? { leadId: v.leadId } : {}),
    ...(v.durationMin ? { durationMin: Number(v.durationMin) } : {}),
    outcome: v.outcome,
  }) as ActivityInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  dueOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateActivity, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetActivity, { id: ctx.params.id! })
  const v = read(ctx)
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
