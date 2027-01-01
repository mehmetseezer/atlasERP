/**
 * Seferler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportTrips,
  ExportTripReport,
  RunTripReport,
  type TripDto,
  type TripReportDto,
  type TripReportId,
  type TripReportInput,
} from '../contracts/index.ts'
import { toTrip, type TripRow } from './trip.ts'
import { withTripTotals, type TripLineRow } from './trip-line.ts'

const EXPORT = { permission: 'logistics.trip.export' } as const
const REPORT = { permission: 'logistics.trip.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: TripDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<TripRow>>>
  readonly groups: Readonly<Record<string, (d: TripDto) => string>>
  readonly totals: Readonly<Record<string, (d: TripDto) => ReportValue>>
  /** Rapora giren durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
const RULES: Readonly<Record<TripReportId, Rule>> = {
  'profit': {
    date: (d) => d.departsOn ?? '',
    filters: {
      source: (v) => ({ source: v }),
      carrierId: (v) => ({ carrier_id: v }),
      vehicleId: (v) => ({ vehicle_id: v }),
    },
    groups: {
      source: (d) => d.source,
      carrierId: (d) => d.carrierId ?? '',
      vehicleId: (d) => d.vehicleId ?? '',
      month: (d) => (d.departsOn ?? '').slice(0, 7),
    },
    totals: {
      revenue: (d) => d.revenue,
      cost: (d) => d.cost,
      profit: (d) => d.profit,
    },
    states: ['planned', 'on_road', 'completed'],
  },
}

function readInput(input: unknown): TripReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(profit)$/ }) ?? '') as TripReportId
  const from = r.text('from', { max: 10, pattern: DATE })
  const to = r.text('to', { max: 10, pattern: DATE })
  const group = r.text('group', { max: 60 })
  const split = r.text('split', { max: 60 })
  // Rapor geçersizse öbür girdiler onun kurallarıyla denetlenemez.
  r.done()
  const rule = RULES[report]
  if (group && !Object.hasOwn(rule.groups, group)) r.issues.push({ path: 'group', message: __('bu raporda böyle bir gruplama yok') })
  if (split && (!group || split === group || !Object.hasOwn(rule.groups, split))) r.issues.push({ path: 'split', message: __('bu gruplamayla kullanılamaz') })
  const nested = r.nested('filters')
  const filters: Record<string, string> = {}
  for (const name of Object.keys(rule.filters)) {
    const value = nested.text(name)
    if (value) filters[name] = value
  }
  r.absorb('filters', nested)
  r.done()
  return { report, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}

export function tripReportQueryHandlers(table: ScopedTable<TripRow>, lines: ScopedTable<TripLineRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, TripDto[]> = {
    query: ExportTrips,
    access: EXPORT,
    async handle() {
      return (await withTripTotals(lines, await table.find({}, { orderBy: [['created_at', 'desc']] }))).map(toTrip)
    },
  }
  async function run(input: TripReportInput): Promise<TripReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<TripRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await withTripTotals(lines, await table.find(where, { orderBy: [['created_at', 'desc']] }))).map(toTrip).filter((d) => !rule.states || rule.states.includes(d.status))
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<TripReportInput, TripReportDto> = {
    query: RunTripReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<TripReportInput, TripReportDto> = {
    query: ExportTripReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
