/** Nakliye · Hasar ve eksik mal: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, decimalText, numberLocale } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportClaims,
  ExportClaimReport,
  ClaimReports,
  RunClaimReport,
  ListOrders,
  ListClaimLinkChoices,
  ClaimMachine,
  ClaimKindOptions,
  ClaimLiableOptions,
  type ClaimDto,
  type ClaimReportDto,
  type ClaimReportId,
  type ClaimReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'claims'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  const [order, baseUser, financeInvoice] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListOrders, {})).map((d) => ({ value: d.id, label: [d.number, d.cargo].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListClaimLinkChoices, { source: 'baseUser' })),
    readable(() => ctx.queries.ask(ListClaimLinkChoices, { source: 'financeInvoice' })),
  ])
  return {
    orderId: order,
    kind: ClaimKindOptions,
    liable: ClaimLiableOptions,
    ownerId: baseUser,
    invoiceId: financeInvoice,
    status: ClaimMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ClaimDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Hasar no'), listed: true, text: (d) => d.number },
  { label: __('Taşıma işi'), listed: true, text: (d) => labelOf(o.orderId, d.orderId) },
  { label: __('Ne oldu'), listed: true, text: (d) => labelOf(o.kind, d.kind) },
  { label: __('Öğrenildiği gün'), listed: true, text: (d) => dmy(d.foundOn) },
  { label: __('Açıklama'), listed: false, text: (d) => d.description },
  { label: __('Müşterinin istediği (TL)'), listed: true, digits: 2, text: (d) => d.claimAmount ?? '' },
  { label: __('Müşteriye ödenecek (TL)'), listed: true, digits: 2, text: (d) => d.agreedAmount ?? '' },
  { label: __('Kim karşılayacak'), listed: true, text: (d) => labelOf(o.liable, d.liable) },
  { label: __('Karşılanacak tutar (TL)'), listed: true, digits: 2, text: (d) => d.recoverAmount ?? '' },
  { label: __('Sigorta dosya no'), listed: false, text: (d) => d.policyNo },
  { label: __('Sorumlu'), listed: false, text: (d) => labelOf(o.ownerId, d.ownerId) },
  { label: __('Yansıtma faturası'), listed: false, text: (d) => labelOf(o.invoiceId, d.invoiceId) },
  { label: __('Ret nedeni'), listed: false, text: (d) => d.closeReason },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly ClaimDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportClaims, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { claimAmount: 2, agreedAmount: 2, recoverAmount: 2 }
const reportOf = (id: ClaimReportId) => ClaimReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: ClaimReportId): ClaimReportInput {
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
function groupsOf(input: ClaimReportInput, data: ClaimReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: ClaimReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: ClaimReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunClaimReport, input), optionsOf(ctx), ctx.can('logistics.claim.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('logistics::claims/report', {
    title: meta.label,
    tabs: [
      { label: __('Hasar ve eksik mal'), href: ctx.url(`${PREFIX}.index`) },
      ...ClaimReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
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
export const exportReport = (id: ClaimReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportClaimReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `claims-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`claims-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
