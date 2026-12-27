/**
 * Yakıt kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportFuelLogs,
  ExportFuelLogReport,
  RunFuelLogReport,
  type FuelLogDto,
  type FuelLogReportDto,
  type FuelLogReportId,
  type FuelLogReportInput,
} from '../contracts/index.ts'
import { toFuelLog, visibleFuelLog, type FuelLogRow } from './fuel-log.ts'

const EXPORT = { permission: 'fleet.fuel-log.export' } as const
const REPORT = { permission: 'fleet.fuel-log.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: FuelLogDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<FuelLogRow>>>
  readonly groups: Readonly<Record<string, (d: FuelLogDto) => string>>
  readonly totals: Readonly<Record<string, (d: FuelLogDto) => ReportValue>>
}
const RULES: Readonly<Record<FuelLogReportId, Rule>> = {
  'summary': {
    date: (d) => d.fueledOn ?? '',
    filters: {
      vehicleId: (v) => ({ vehicle_id: v }),
      driverId: (v) => ({ driver_id: v }),
    },
    groups: {
      vehicleId: (d) => d.vehicleId,
      driverId: (d) => d.driverId ?? '',
      station: (d) => d.station,
      month: (d) => (d.fueledOn ?? '').slice(0, 7),
    },
    totals: {
      liters: (d) => d.liters,
      amount: (d) => d.amount,
    },
  },
}

function readInput(input: unknown): FuelLogReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as FuelLogReportId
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

export function fuelLogReportQueryHandlers(table: ScopedTable<FuelLogRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, FuelLogDto[]> = {
    query: ExportFuelLogs,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleFuelLog(ctx))).map(toFuelLog)
    },
  }
  async function run(input: FuelLogReportInput, ctx: Parameters<typeof visibleFuelLog>[0]): Promise<FuelLogReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<FuelLogRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleFuelLog(ctx))).map(toFuelLog)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<FuelLogReportInput, FuelLogReportDto> = {
    query: RunFuelLogReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<FuelLogReportInput, FuelLogReportDto> = {
    query: ExportFuelLogReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
