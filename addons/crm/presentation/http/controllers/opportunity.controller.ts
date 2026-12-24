/** Müşteri ilişkileri · Fırsatlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateOpportunity,
  DeleteOpportunity,
  GetOpportunity,
  ListOpportunities,
  UpdateOpportunity,
  QuoteOpportunity,
  WinOpportunity,
  LoseOpportunity,
  ReopenOpportunity,
  OpportunityMachine,
  ListStages,
  ListCampaigns,
  ListLostReasons,
  ListOpportunityLinkChoices,
  GetOpportunityLinked,
  OpportunityPanel,
  type OpportunityDetailDto,
  type OpportunityDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './opportunity-line.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'opportunities'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.opportunity.create'), ctx.can('crm.opportunity.update'), ctx.can('crm.opportunity.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'contactsPartner' }))
const stageOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListStages, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'baseUser' }))
const campaignOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCampaigns, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const salesQuotationOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'salesQuotation' }))
const lostReasonOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLostReasons, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => OpportunityMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'quote': QuoteOpportunity,
  'win': WinOpportunity,
  'lose': LoseOpportunity,
  'reopen': ReopenOpportunity,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: OpportunityDetailDto) {
  const index = OpportunityMachine.states.findIndex((st) => st.id === record.status)
  const allowed = await Promise.all(OpportunityMachine.transitions.map((t) => ctx.can(`crm.opportunity.${t.id}`)))
  return {
    steps: OpportunityMachine.states.map((st, i) => ({
      label: st.label,
      state: i < index ? 'done' : i === index ? 'current' : 'todo',
    })),
    badge: { text: statusLabel(record.status), variant: record.status === OpportunityMachine.initial ? 'info' : 'neutral' },
    actions: OpportunityMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('crm.opportunity.report'), ctx.can('crm.opportunity.export')])
  return [
    ...(canReport ? [{ text: 'Huni raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-pipeline`) }] : []),
    ...(canReport ? [{ text: 'Kayıp analizi', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-lost`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], reports, contactsPartnerChoices, stageChoices] = await Promise.all([
    ctx.queries.ask(ListOpportunities, {}),
    can(ctx),
    outputs(ctx),
    contactsPartnerOptions(ctx),
    stageOptions(ctx),
  ])
  return respond.view('crm::opportunities/index', {
    canCreate,
    reports,
    rows: rows.map((d) => ({
      id: d.id,
      cells: [d.number, d.name, optionLabel(contactsPartnerChoices, d.partnerId), optionLabel(stageChoices, d.stageId), money(d.expectedRevenue), dmy(d.expectedClose), money(d.amountTotal), statusLabel(d.status)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  partnerId: string
  stageId: string
  expectedRevenue: string
  expectedClose: string
  probability: string
  ownerId: string
  campaignId: string
  quotationId: string
  lostReasonId: string
  lostNote: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: OpportunityDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices, stageChoices, baseUserChoices, campaignChoices, salesQuotationChoices, lostReasonChoices] = await Promise.all([contactsPartnerOptions(ctx), stageOptions(ctx), baseUserOptions(ctx), campaignOptions(ctx), salesQuotationOptions(ctx), lostReasonOptions(ctx)])
  const open = !record || (OpportunityMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const editable = record ? canUpdate && open : canCreate
  const panels = record ? await ctx.panels(OpportunityPanel, { opportunityId: record.id, status: record.status }) : []
  return respond.view(
    'crm::opportunities/form',
    {
      record: record ?? null,
      title: record ? record.name : 'Yeni fırsat',
      number: record ? record.number : '',
      values,
      options: {
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        stageId: withCurrent(stageChoices, values.stageId),
        ownerId: withCurrent(baseUserChoices, values.ownerId),
        campaignId: withCurrent(campaignChoices, values.campaignId),
        quotationId: withCurrent(salesQuotationChoices, values.quotationId),
        lostReasonId: withCurrent(lostReasonChoices, values.lostReasonId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      totals: record ? { rows: [], grand: { label: 'Ürün toplamı', value: money(record.amountTotal) } } : null,
      deletable: !!record && canDelete && record.status === OpportunityMachine.initial,
      ...flow,
      linked: record ? await ctx.queries.ask(GetOpportunityLinked, { id: record.id }) : [],
      panels,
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

const valuesOf = (d: OpportunityDetailDto): Values => ({
  name: d.name,
  partnerId: d.partnerId ?? '',
  stageId: d.stageId ?? '',
  expectedRevenue: d.expectedRevenue ?? '',
  expectedClose: d.expectedClose ?? '',
  probability: d.probability === null ? '' : String(d.probability),
  ownerId: d.ownerId ?? '',
  campaignId: d.campaignId ?? '',
  quotationId: d.quotationId ?? '',
  lostReasonId: d.lostReasonId ?? '',
  lostNote: d.lostNote,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  partnerId: str(ctx.body.partnerId),
  stageId: str(ctx.body.stageId),
  expectedRevenue: str(ctx.body.expectedRevenue),
  expectedClose: str(ctx.body.expectedClose),
  probability: str(ctx.body.probability),
  ownerId: str(ctx.body.ownerId),
  campaignId: str(ctx.body.campaignId),
  quotationId: str(ctx.body.quotationId),
  lostReasonId: str(ctx.body.lostReasonId),
  lostNote: str(ctx.body.lostNote),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.partnerId ? { partnerId: v.partnerId } : {}),
    ...(v.stageId ? { stageId: v.stageId } : {}),
    ...(v.expectedRevenue ? { expectedRevenue: v.expectedRevenue } : {}),
    ...(v.expectedClose ? { expectedClose: v.expectedClose } : {}),
    ...(v.probability ? { probability: Number(v.probability) } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.campaignId ? { campaignId: v.campaignId } : {}),
    ...(v.quotationId ? { quotationId: v.quotationId } : {}),
    ...(v.lostReasonId ? { lostReasonId: v.lostReasonId } : {}),
    lostNote: v.lostNote,
    lines: lineInputs(v.lines),
  }) as OpportunityDocumentInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateOpportunity, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateOpportunity, {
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
  const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
  return respond.view('crm::opportunities/delete', {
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
    const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteOpportunity, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
