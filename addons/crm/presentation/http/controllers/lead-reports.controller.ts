/** Müşteri ilişkileri · Adaylar: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated, dateText, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportLeads,
  ExportLeadReport,
  LeadReports,
  RunLeadReport,
  ListSources,
  ListCampaigns,
  ListOpportunities,
  ListStages,
  ListLeadLinkChoices,
  LeadMachine,
  LeadIndustryOptions,
  LeadCompanySizeOptions,
  type LeadDto,
  type LeadReportDto,
  type LeadReportId,
  type LeadReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'leads'
interface Option {
  readonly value: string
  readonly label: string
}
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''
const YES_NO: readonly Option[] = translated([{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }])

/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const [baseTaxOffice, source, campaign, baseUser, contactsPartner, opportunity, stage] = await Promise.all([
    readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'baseTaxOffice' })),
    readable(async () =>
      (await ctx.queries.ask(ListSources, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListCampaigns, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'baseUser' })),
    readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'contactsPartner' })),
    readable(async () =>
      (await ctx.queries.ask(ListOpportunities, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListStages, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    industry: LeadIndustryOptions,
    companySize: LeadCompanySizeOptions,
    taxOfficeId: baseTaxOffice,
    sourceId: source,
    campaignId: campaign,
    ownerId: baseUser,
    consentMarketing: YES_NO,
    partnerId: contactsPartner,
    opportunityId: opportunity,
    stageId: stage,
    status: LeadMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: LeadDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Aday no'), listed: true, text: (d) => d.number },
  { label: __('Konu'), listed: true, text: (d) => d.title },
  { label: __('Şirket'), listed: true, text: (d) => d.companyName },
  { label: __('Kişi'), listed: true, text: (d) => d.contactName },
  { label: __('E-posta'), listed: true, text: (d) => d.email },
  { label: __('Telefon'), listed: true, text: (d) => d.phone },
  { label: __('Sektör'), listed: false, text: (d) => labelOf(o.industry, d.industry) },
  { label: __('Şirket büyüklüğü'), listed: false, text: (d) => labelOf(o.companySize, d.companySize) },
  { label: __('Talep'), listed: false, text: (d) => d.message },
  { label: __('Vergi no'), listed: false, text: (d) => d.taxNumber },
  { label: __('Vergi dairesi'), listed: false, text: (d) => labelOf(o.taxOfficeId, d.taxOfficeId) },
  { label: __('Kaynak'), listed: false, text: (d) => labelOf(o.sourceId, d.sourceId) },
  { label: __('Kampanya'), listed: false, text: (d) => labelOf(o.campaignId, d.campaignId) },
  { label: __('Sahip'), listed: false, text: (d) => labelOf(o.ownerId, d.ownerId) },
  { label: __('Puan'), listed: false, digits: 0, text: (d) => String(d.score ?? '') },
  { label: __('Pazarlama rızası'), listed: false, text: (d) => labelOf(o.consentMarketing, String(d.consentMarketing)) },
  { label: __('Eleme nedeni'), listed: false, text: (d) => d.disqualifyReason },
  { label: __('Cari'), listed: false, text: (d) => labelOf(o.partnerId, d.partnerId) },
  { label: __('Fırsat'), listed: false, text: (d) => labelOf(o.opportunityId, d.opportunityId) },
  { label: __('Fırsat aşaması'), listed: false, text: (d) => labelOf(o.stageId, d.stageId) },
  { label: __('Durum'), listed: true, text: (d) => labelOf(o.status, d.status) },
]

const csvNumber = decimalText
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly LeadDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportLeads, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = {  }
const reportOf = (id: LeadReportId) => LeadReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: LeadReportId): LeadReportInput {
  const text = (k: string) => (typeof ctx.query[k] === 'string' ? ctx.query[k].slice(0, 200) : '')
  const date = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text(k)) ? text(k) : '')
  const report = reportOf(id)
  const group = report.groups.some((g) => g.name === text('group')) ? text('group') : ''
  const split = group && text('split') !== group && report.groups.some((g) => g.name === text('split')) ? text('split') : ''
  const filters = Object.fromEntries(report.filters.map((f): [string, string] => [f.name, text(`f_${f.name}`)]).filter(([, v]) => v))
  return { report: id, ...(date('from') ? { from: date('from') } : {}), ...(date('to') ? { to: date('to') } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}

/** Gruplanan değerin ekrandaki adı */
function groupLabel(options: Options, group: string, key: string): string {
  if (!key) return __('Belirtilmemiş')
  if (group === 'month') return dateText(key)
  const list = (options as Readonly<Record<string, readonly Option[]>>)[group]
  return list ? labelOf(list, key) : key
}

/** Grupları etiketler ve sıralar: ay eskiden yeniye, öbürleri büyükten küçüğe. */
function groupsOf(input: LeadReportInput, data: LeadReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: LeadReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: LeadReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunLeadReport, input), optionsOf(ctx), ctx.can('crm.lead.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('crm::leads/report', {
    title: meta.label,
    tabs: [
      { label: __('Adaylar'), href: ctx.url(`${PREFIX}.index`) },
      ...LeadReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
    ],
    count: data.total.count,
    dateLabel: meta.date,
    values: { from: input.from ?? '', to: input.to ?? '', group: input.group ?? '', split: input.split ?? '' },
    filters: meta.filters.map((f) => ({ name: `f_${f.name}`, label: f.label, value: input.filters?.[f.name] ?? '', options: lists[f.name] ?? [] })),
    groups: meta.groups.map((g) => ({ value: g.name, label: g.label })),
    totals: meta.totals.map((t) => ({ label: t.label, value: totalText(t.name, data.total.totals[t.name] ?? '0') })),
    charts: reportCharts({ report: meta, input, data, digits: TOTAL_DIGITS, label: (group, key) => groupLabel(options, group, key), query, action: ctx.url(`${PREFIX}.report-${id}`) }),
    heads: input.group
      ? [{ label: groupName, num: false }, { label: __('Kayıt'), num: true }, ...meta.totals.map((t) => ({ label: t.label, num: true }))]
      : columns.map((x) => ({ label: x.label, num: x.digits !== undefined })),
    rows: input.group
      ? groups.map((g) => ({ href: '', cells: [g.label, String(g.count), ...meta.totals.map((t) => totalText(t.name, g.totals[t.name] ?? '0'))] }))
      : data.records.map((d) => ({
          href: ctx.url(`${PREFIX}.show`, { id: d.id }),
          cells: columns.map((x) => (x.digits === undefined ? x.text(d) : num(x.text(d), x.digits))),
        })),
    links: { action: ctx.url(`${PREFIX}.report-${id}`), export: canExport ? href(`${PREFIX}.report-${id}-export`) : '' },
  })
}

/** Ekrandaki raporun aynı ölçütlerle CSV hâli */
export const exportReport = (id: LeadReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportLeadReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `leads-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`leads-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
