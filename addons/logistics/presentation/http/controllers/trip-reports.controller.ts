/** Nakliye · Seferler: dışa aktarma ve rapor ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, decimalText, numberLocale } from '@atlas/kernel'
import { localDate, reportCharts, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportTrips,
  ExportTripReport,
  TripReports,
  RunTripReport,
  ListCarriers,
  ListCarrierVehicles,
  ListCarrierDrivers,
  ListTripLinkChoices,
  TripMachine,
  TripSourceOptions,
  type TripDto,
  type TripReportDto,
  type TripReportId,
  type TripReportInput,
} from '../../../contracts/index.ts'

const PREFIX = 'trips'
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
  const [fleetVehicle, fleetDriver, carrier, carrierVehicle, carrierDriver, baseUser, financeVendorBill] = await Promise.all([
    readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'fleetVehicle' })),
    readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'fleetDriver' })),
    readable(async () =>
      (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListCarrierVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListCarrierDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'baseUser' })),
    readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'financeVendorBill' })),
  ])
  return {
    source: TripSourceOptions,
    vehicleId: fleetVehicle,
    driverId: fleetDriver,
    carrierId: carrier,
    carrierVehicleId: carrierVehicle,
    carrierDriverId: carrierDriver,
    managerId: baseUser,
    billId: financeVendorBill,
    status: TripMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: TripDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Sefer no'), listed: true, text: (d) => d.number },
  { label: __('Araç'), listed: true, text: (d) => labelOf(o.source, d.source) },
  { label: __('Aracımız'), listed: false, text: (d) => labelOf(o.vehicleId, d.vehicleId) },
  { label: __('Sürücümüz'), listed: true, text: (d) => labelOf(o.driverId, d.driverId) },
  { label: __('Nakliyeci'), listed: true, text: (d) => labelOf(o.carrierId, d.carrierId) },
  { label: __('Nakliyeciyle anlaşılan (KDV hariç, TL)'), listed: false, digits: 2, text: (d) => d.purchaseAmount ?? '' },
  { label: __('Dış araç'), listed: false, text: (d) => labelOf(o.carrierVehicleId, d.carrierVehicleId) },
  { label: __('Dış şoför'), listed: false, text: (d) => labelOf(o.carrierDriverId, d.carrierDriverId) },
  { label: __('Çıkış günü'), listed: true, text: (d) => dmy(d.departsOn) },
  { label: __('Tahmini bitiş'), listed: false, text: (d) => dmy(d.returnsOn) },
  { label: __('Sorumlu'), listed: false, text: (d) => labelOf(o.managerId, d.managerId) },
  { label: __('Plaka'), listed: true, text: (d) => d.plate },
  { label: __('Satış (TL)'), listed: true, digits: 2, text: (d) => d.revenue ?? '' },
  { label: __('Maliyet (TL)'), listed: true, digits: 2, text: (d) => d.cost ?? '' },
  { label: __('Kâr (TL)'), listed: true, digits: 2, text: (d) => d.profit ?? '' },
  { label: __('Yola çıktı'), listed: false, text: (d) => dmy(d.departedOn) },
  { label: __('Tamamlandı'), listed: false, text: (d) => dmy(d.completedOn) },
  { label: __('Nakliyeci faturası'), listed: false, text: (d) => labelOf(o.billId, d.billId) },
  { label: __('Şoför bağlantısı'), listed: false, text: (d) => d.token },
  { label: __('İptal nedeni'), listed: false, text: (d) => d.cancelReason },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
  { label: __('Giderler'), listed: true, digits: 2, text: (d) => d.amountTotal },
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
const recordRows = (columns: readonly Column[], records: readonly TripDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportTrips, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}

const num = (v: string, digits: number) =>
  v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
const TOTAL_DIGITS: Readonly<Record<string, number>> = { revenue: 2, cost: 2, profit: 2 }
const reportOf = (id: TripReportId) => TripReports.find((r) => r.id === id)!

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır. */
function criteria(ctx: HttpRequestContext, id: TripReportId): TripReportInput {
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
function groupsOf(input: TripReportInput, data: TripReportDto, options: Options) {
  const first = reportOf(input.report).totals[0]?.name
  const size = (g: TripReportDto['groups'][number]) => (first ? Number(g.totals[first]) : g.count)
  return data.groups
    .map((g) => ({ ...g, label: groupLabel(options, input.group ?? '', g.key), size: size(g) }))
    .sort((a, b) => (input.group === 'month' ? a.key.localeCompare(b.key) : b.size - a.size || a.label.localeCompare(b.label, 'tr')))
}

export const report = (id: TripReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const meta = reportOf(id)
  const [data, options, canExport] = await Promise.all([ctx.queries.ask(RunTripReport, input), optionsOf(ctx), ctx.can('logistics.trip.export')])
  const totalText = (name: string, v: string) => num(v, TOTAL_DIGITS[name] ?? 0)
  const columns = columnsOf(options).filter((x) => x.listed)
  const groups = groupsOf(input, data, options)
  const groupName = meta.groups.find((g) => g.name === input.group)?.label ?? ''
  const lists: Readonly<Record<string, readonly Option[]>> = options
  const query = new URLSearchParams(Object.entries(ctx.query).filter((x): x is [string, string] => typeof x[1] === 'string' && x[1] !== ''))
  const href = (name: string) => (query.size ? `${ctx.url(name)}?${query}` : ctx.url(name))
  return respond.view('logistics::trips/report', {
    title: meta.label,
    tabs: [
      { label: __('Seferler'), href: ctx.url(`${PREFIX}.index`) },
      ...TripReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`), active: r.id === id })),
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
export const exportReport = (id: TripReportId) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const input = criteria(ctx, id)
  const [data, options] = await Promise.all([ctx.queries.ask(ExportTripReport, input), optionsOf(ctx)])
  if (input.group) {
    const { groups, totals } = reportOf(id)
    return download(
      `trips-${id}`,
      [groups.find((g) => g.name === input.group)?.label ?? '', __('Kayıt'), ...totals.map((t) => t.label)],
      groupsOf(input, data, options).map((g) => [g.label, String(g.count), ...totals.map((t) => csvNumber(g.totals[t.name] ?? '0'))])
    )
  }
  const columns = columnsOf(options)
  return download(`trips-${id}`, columns.map((x) => x.label), recordRows(columns, data.records))
}
