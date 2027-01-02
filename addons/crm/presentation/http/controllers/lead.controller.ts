/** Müşteri ilişkileri · Adaylar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateLead,
  DeleteLead,
  GetLead,
  UpdateLead,
  ContactLead,
  QualifyLead,
  ConvertLead,
  DisqualifyLead,
  LeadMachine,
  LeadIndustryOptions,
  LeadCompanySizeOptions,
  ListSources,
  ListCampaigns,
  ListOpportunities,
  ListStages,
  ListLeadLinkChoices,
  GetLeadCustomFields,
  GetLeadScore,
  GetLeadScoring,
  PageLeads,
  type LeadDto,
  type LeadInput,
} from '../../../contracts/index.ts'
import { relationshipView } from '../follow-up-view.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { leadDuplicates } from './lead-duplicates.controller.ts'

const PREFIX = 'leads'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.lead.create'), ctx.can('crm.lead.update'), ctx.can('crm.lead.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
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

const baseTaxOfficeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'baseTaxOffice' }))
const sourceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListSources, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const campaignOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCampaigns, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'baseUser' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'contactsPartner' }))
const opportunityOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListOpportunities, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const stageOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListStages, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => LeadMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'contact': ContactLead,
  'qualify': QualifyLead,
  'convert': ConvertLead,
  'disqualify': DisqualifyLead,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Bilgi isteyen düğmeler kendi ekranını açar (ADR-0084). */
const PAGES: Readonly<Partial<Record<TransitionId, string>>> = { convert: 'to-opportunity', disqualify: 'close' }

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: LeadDto) {
  const allowed = await Promise.all(LeadMachine.transitions.map((t) => ctx.can(`crm.lead.${t.id}`)))
  return {
    steps: processSteps(LeadMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(LeadMachine, record.status) },
    actions: LeadMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        // Fırsata geçiş ara adımları kendisi yapar: her açık adaydan başlar.
        const from: readonly string[] = t.id === 'convert' ? LeadMachine.editable : t.from
        const ready = from.includes(record.status)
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
  const [canReport, canExport, canImport] = await Promise.all([ctx.can('crm.lead.report'), ctx.can('crm.lead.export'), ctx.can('crm.lead.import')])
  return [
    ...(canImport ? [{ text: __('Listeden aktar'), icon: 'ti ti-file-import', href: ctx.url('lead-import.new') }] : []),
    ...(canReport ? [{ text: __('Kaynak raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-sources`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetLeadCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetLeadCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Aday no' },
  { value: 'title', label: 'Konu' },
  { value: 'companyName', label: 'Şirket' },
  { value: 'contactName', label: 'Kişi' },
  { value: 'email', label: 'E-posta' },
  { value: 'phone', label: 'Telefon' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports] = await Promise.all([
    can(ctx),
    outputs(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, { hotScore }] = await Promise.all([ctx.queries.ask(PageLeads, { grid }), ctx.queries.ask(GetLeadScoring, {})])
  return respond.view('crm::leads/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.number, d.title, d.companyName, d.contactName, d.email, d.phone, statusLabel(d.status), d.score === null ? '' : String(d.score)],
      hot: (LeadMachine.editable as readonly string[]).includes(d.status) && (d.score ?? 0) >= hotScore,
      tone: stateTone(LeadMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  title: string
  companyName: string
  contactName: string
  email: string
  phone: string
  industry: string
  companySize: string
  message: string
  taxNumber: string
  taxOfficeId: string
  sourceId: string
  campaignId: string
  ownerId: string
  score: string
  consentMarketing: string
  disqualifyReason: string
  partnerId: string
  opportunityId: string
  stageId: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: LeadDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [baseTaxOfficeChoices, sourceChoices, campaignChoices, baseUserChoices, contactsPartnerChoices, opportunityChoices, stageChoices] = await Promise.all([baseTaxOfficeOptions(ctx), sourceOptions(ctx), campaignOptions(ctx), baseUserOptions(ctx), contactsPartnerOptions(ctx), opportunityOptions(ctx), stageOptions(ctx)])
  const open = !record || (LeadMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const relation = record ? await relationshipView(ctx, { leadId: record.id }) : null
  return respond.view(
    'crm::leads/form',
    {
      record: record ?? null,
      title: record ? record.title : __('Yeni aday'),
      number: record ? record.number : '',
      values,
      options: {
        industry: LeadIndustryOptions,
        companySize: LeadCompanySizeOptions,
        taxOfficeId: withCurrent(baseTaxOfficeChoices, values.taxOfficeId),
        sourceId: withCurrent(sourceChoices, values.sourceId),
        campaignId: withCurrent(campaignChoices, values.campaignId),
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        opportunityId: withCurrent(opportunityChoices, values.opportunityId),
        stageId: withCurrent(stageChoices, values.stageId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && record.status === LeadMachine.initial,
      ...flow,
      score: record ? await ctx.queries.ask(GetLeadScore, { id: record.id }) : { ...(await ctx.queries.ask(GetLeadScoring, {})), hot: false, parts: [] },
      duplicates: record ? await leadDuplicates(ctx, record) : null,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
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

const valuesOf = (d: LeadDto): Values => ({
  title: d.title,
  companyName: d.companyName,
  contactName: d.contactName,
  email: d.email,
  phone: d.phone,
  industry: d.industry ?? '',
  companySize: d.companySize ?? '',
  message: d.message,
  taxNumber: d.taxNumber,
  taxOfficeId: d.taxOfficeId ?? '',
  sourceId: d.sourceId ?? '',
  campaignId: d.campaignId ?? '',
  ownerId: d.ownerId ?? '',
  score: d.score === null ? '' : String(d.score),
  consentMarketing: d.consentMarketing ? 'true' : '',
  disqualifyReason: d.disqualifyReason,
  partnerId: d.partnerId ?? '',
  opportunityId: d.opportunityId ?? '',
  stageId: d.stageId ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  title: str(ctx.body.title),
  companyName: str(ctx.body.companyName),
  contactName: str(ctx.body.contactName),
  email: str(ctx.body.email),
  phone: str(ctx.body.phone),
  industry: str(ctx.body.industry),
  companySize: str(ctx.body.companySize),
  message: str(ctx.body.message),
  taxNumber: str(ctx.body.taxNumber),
  taxOfficeId: str(ctx.body.taxOfficeId),
  sourceId: str(ctx.body.sourceId),
  campaignId: str(ctx.body.campaignId),
  ownerId: str(ctx.body.ownerId),
  score: str(ctx.body.score),
  consentMarketing: flag(ctx.body.consentMarketing) ? 'true' : '',
  disqualifyReason: str(ctx.body.disqualifyReason),
  partnerId: str(ctx.body.partnerId),
  opportunityId: str(ctx.body.opportunityId),
  stageId: str(ctx.body.stageId),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    title: v.title,
    companyName: v.companyName,
    contactName: v.contactName,
    email: v.email,
    phone: v.phone,
    ...(v.industry ? { industry: v.industry } : {}),
    ...(v.companySize ? { companySize: v.companySize } : {}),
    message: v.message,
    taxNumber: v.taxNumber,
    ...(v.taxOfficeId ? { taxOfficeId: v.taxOfficeId } : {}),
    ...(v.sourceId ? { sourceId: v.sourceId } : {}),
    ...(v.campaignId ? { campaignId: v.campaignId } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.score ? { score: Number(v.score) } : {}),
    consentMarketing: v.consentMarketing === 'true',
    disqualifyReason: v.disqualifyReason,
    ...(v.partnerId ? { partnerId: v.partnerId } : {}),
    ...(v.opportunityId ? { opportunityId: v.opportunityId } : {}),
    ...(v.stageId ? { stageId: v.stageId } : {}),
    ...(v.custom ? { custom: v.custom } : {}),
  }) as LeadInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  ownerId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateLead, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLead, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLead, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateLead, {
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
  const record = await ctx.queries.ask(GetLead, { id: ctx.params.id! })
  return respond.view('crm::leads/delete', {
    record,
    title: record.title,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetLead, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteLead, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetLead, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
