/**
 * Servisler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportServices,
  ExportServiceReport,
  RunServiceReport,
  type ServiceDto,
  type ServiceReportDto,
  type ServiceReportId,
  type ServiceReportInput,
} from '../contracts/index.ts'
import { toService, visibleService, type ServiceRow } from './service.ts'

const EXPORT = { permission: 'fleet.service.export' } as const
const REPORT = { permission: 'fleet.service.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ServiceDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<ServiceRow>>>
  readonly groups: Readonly<Record<string, (d: ServiceDto) => string>>
  readonly totals: Readonly<Record<string, (d: ServiceDto) => ReportValue>>
}
const RULES: Readonly<Record<ServiceReportId, Rule>> = {
  'summary': {
    date: (d) => d.doneOn ?? '',
    filters: {
      vehicleId: (v) => ({ vehicle_id: v }),
      typeId: (v) => ({ type_id: v }),
    },
    groups: {
      vehicleId: (d) => d.vehicleId,
      typeId: (d) => d.typeId,
      month: (d) => (d.doneOn ?? '').slice(0, 7),
    },
    totals: {
      cost: (d) => d.cost,
    },
  },
}

function readInput(input: unknown): ServiceReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as ServiceReportId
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

export function serviceReportQueryHandlers(table: ScopedTable<ServiceRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ServiceDto[]> = {
    query: ExportServices,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleService(ctx))).map(toService)
    },
  }
  async function run(input: ServiceReportInput, ctx: Parameters<typeof visibleService>[0]): Promise<ServiceReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ServiceRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleService(ctx))).map(toService)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<ServiceReportInput, ServiceReportDto> = {
    query: RunServiceReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<ServiceReportInput, ServiceReportDto> = {
    query: ExportServiceReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
