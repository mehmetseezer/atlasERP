/** Müşteri ilişkileri · Fırsatlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateOpportunity,
  DeleteOpportunity,
  GetOpportunity,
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
  GetOpportunityCustomFields,
  OpportunityPanel,
  PageOpportunities,
  type OpportunityDetailDto,
  type OpportunityDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './opportunity-line.ts'
import { relationshipView } from '../follow-up-view.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'opportunities'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.opportunity.create'), ctx.can('crm.opportunity.update'), ctx.can('crm.opportunity.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

/** Bilgi isteyen düğmeler kendi ekranını açar (ADR-0084). */
const PAGES: Readonly<Partial<Record<TransitionId, string>>> = { lose: 'close' }

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: OpportunityDetailDto) {
  const allowed = await Promise.all(OpportunityMachine.transitions.map((t) => ctx.can(`crm.opportunity.${t.id}`)))
  return {
    steps: processSteps(OpportunityMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(OpportunityMachine, record.status) },
    actions: OpportunityMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        const page = PAGES[t.id]
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          href: page && ready ? ctx.url(`${PREFIX}.${page}`, { id: record.id }) : '',
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('crm.opportunity.report'), ctx.can('crm.opportunity.export')])
  return [
    ...(canReport ? [{ text: __('Huni raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-pipeline`) }] : []),
    ...(canReport ? [{ text: __('Kayıp analizi'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-lost`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function opportunityViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Huni'), icon: 'ti ti-layout-kanban' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const opportunityMine = <T extends { readonly ownerId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.ownerId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetOpportunityCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetOpportunityCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, contactsPartnerChoices, stageChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    contactsPartnerOptions(ctx),
    stageOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Fırsat no') },
    { value: 'name', label: __('Ad') },
    { value: 'partnerId', label: __('Cari'), options: contactsPartnerChoices },
    { value: 'stageId', label: __('Aşama'), options: stageChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageOpportunities, { grid })
  return respond.view('crm::opportunities/index', {
    canCreate,
    views: opportunityViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.name, optionLabel(contactsPartnerChoices, d.partnerId), optionLabel(stageChoices, d.stageId), money(d.expectedRevenue), dmy(d.expectedClose), money(d.amountTotal), statusLabel(d.status)],
      tone: stateTone(OpportunityMachine, d.status),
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
  custom?: Record<string, unknown> | undefined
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
  const relation = record ? await relationshipView(ctx, { opportunityId: record.id }) : null
  return respond.view(
    'crm::opportunities/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni fırsat'),
      number: record ? record.number : '',
      values,
      options: {
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        stageId: withCurrent(stageChoices, values.stageId),
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
        campaignId: withCurrent(campaignChoices, values.campaignId),
        quotationId: withCurrent(salesQuotationChoices, values.quotationId),
        lostReasonId: withCurrent(lostReasonChoices, values.lostReasonId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      totals: record ? { rows: [], grand: { label: __('Ürün toplamı'), value: money(record.amountTotal) } } : null,
      deletable: !!record && canDelete && record.status === OpportunityMachine.initial,
      ...flow,
      linked: record ? await ctx.queries.ask(GetOpportunityLinked, { id: record.id }) : [],
      // Aktiviteler bu sayfada "Görüşmeler" bölümündedir.
      panels: relation ? panels.filter((x) => !x.id.endsWith('activity-opportunity-panel')) : panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      measures: record ? [{ label: __('Ağırlıklı gelir'), value: record.weightedRevenue === null ? '' : money(record.weightedRevenue) }] : [],
      relation,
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
    ...(v.custom ? { custom: v.custom } : {}),
  }) as OpportunityDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  ownerId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateOpportunity, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOpportunity, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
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
