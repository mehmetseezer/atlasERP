/** Nakliye · Taşıma işleri: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, decimalText, numberLocale } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportOrders,
  ExportOrderReport,
  OrderReports,
  RunOrderReport,
  ListTrips,
  ListOrderLinkChoices,
  OrderMachine,
  OrderLoadTypeOptions,
  OrderBodyOptions,
  type OrderDto,
  type OrderReportDto,
  type OrderReportId,
  type OrderReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'orders'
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
  const [contactsPartner, baseUser, trip, financeInvoice] = await Promise.all([
    readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'baseUser' })),
    readable(async () =>
      (await ctx.queries.ask(ListTrips, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
    readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'financeInvoice' })),
  ])
  return {
    customerId: contactsPartner,
    ownerId: baseUser,
    loadType: OrderLoadTypeOptions,
    body: OrderBodyOptions,
    tripId: trip,
    invoiceId: financeInvoice,
    status: OrderMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: OrderDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('İş no'), listed: true, text: (d) => d.number },
  { label: __('Müşteri'), listed: true, text: (d) => labelOf(o.customerId, d.customerId) },
  { label: __('Müşterinin referansı'), listed: false, text: (d) => d.customerRef },
  { label: __('Müşteriye satış (KDV hariç, TL)'), listed: true, digits: 2, text: (d) => d.saleAmount ?? '' },
  { label: __('Sorumlu'), listed: false, text: (d) => labelOf(o.ownerId, d.ownerId) },
  { label: __('Yükleme yeri'), listed: true, text: (d) => d.loadPlace },
  { label: __('Adres'), listed: false, text: (d) => d.loadAddress },
  { label: __('Yükleme günü'), listed: true, text: (d) => dmy(d.loadOn) },
  { label: __('Saat'), listed: false, text: (d) => d.loadTime },
  { label: __('Yetkili ve telefon'), listed: false, text: (d) => d.loadContact },
  { label: __('Teslim yeri'), listed: true, text: (d) => d.unloadPlace },
  { label: __('Adres'), listed: false, text: (d) => d.unloadAddress },
  { label: __('Teslim günü'), listed: false, text: (d) => dmy(d.unloadOn) },
  { label: __('Saat'), listed: false, text: (d) => d.unloadTime },
  { label: __('Alıcı'), listed: false, text: (d) => d.receiver },
  { label: __('Alıcı telefonu'), listed: false, text: (d) => d.receiverPhone },
  { label: __('Yükleme şekli'), listed: false, text: (d) => labelOf(o.loadType, d.loadType) },
  { label: __('Yük'), listed: true, text: (d) => d.cargo },
  { label: __('Ağırlık (kg)'), listed: false, digits: 0, text: (d) => d.weightKg ?? '' },
  { label: __('Palet ya da kap'), listed: false, digits: 0, text: (d) => String(d.pallets ?? '') },
  { label: __('İstenen araç'), listed: false, text: (d) => labelOf(o.body, d.body) },
  { label: __('Sefer'), listed: true, text: (d) => labelOf(o.tripId, d.tripId) },
  { label: __('Maliyet payı (TL)'), listed: true, digits: 2, text: (d) => d.cost ?? '' },
  { label: __('Kâr (TL)'), listed: true, digits: 2, text: (d) => d.profit ?? '' },
  { label: __('Teslim edildi'), listed: false, text: (d) => dmy(d.deliveredOn) },
  { label: __('Teslim alan'), listed: false, text: (d) => d.deliveredTo },
  { label: __('Müşteri faturası'), listed: false, text: (d) => labelOf(o.invoiceId, d.invoiceId) },
  { label: __('İptal nedeni'), listed: false, text: (d) => d.cancelReason },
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
const recordRows = (columns: readonly Column[], records: readonly OrderDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportOrders, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { saleAmount: 2, cost: 2, profit: 2 }
const reportOf = (id: OrderReportId) => OrderReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: OrderReportId): OrderReportInput {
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
function groupsOf(input: OrderReportInput, data: OrderReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: OrderReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: OrderReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunOrderReport, input), optionsOf(ctx), ctx.can('logistics.order.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('logistics::orders/report', {
    title: meta.label,
    tabs: [
      { label: __('Taşıma işleri'), href: ctx.url(`${PREFIX}.index`) },
      ...OrderReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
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
export const exportReport = (id: OrderReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportOrderReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `orders-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`orders-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
