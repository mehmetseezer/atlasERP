/**
 * Hasar ve cezalar: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportIncidents,
  ExportIncidentReport,
  RunIncidentReport,
  type IncidentDto,
  type IncidentReportDto,
  type IncidentReportId,
  type IncidentReportInput,
} from '../contracts/index.ts'
import { toIncident, visibleIncident, type IncidentRow } from './incident.ts'

const EXPORT = { permission: 'fleet.incident.export' } as const
const REPORT = { permission: 'fleet.incident.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: IncidentDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<IncidentRow>>>
  readonly groups: Readonly<Record<string, (d: IncidentDto) => string>>
  readonly totals: Readonly<Record<string, (d: IncidentDto) => ReportValue>>
}
const RULES: Readonly<Record<IncidentReportId, Rule>> = {
  'summary': {
    date: (d) => d.occurredOn ?? '',
    filters: {
      vehicleId: (v) => ({ vehicle_id: v }),
      type: (v) => ({ type: v }),
      driverId: (v) => ({ driver_id: v }),
      chargedToDriver: (v) => ({ charged_to_driver: v === 'true' ? 1 : 0 }),
    },
    groups: {
      type: (d) => d.type,
      vehicleId: (d) => d.vehicleId,
      driverId: (d) => d.driverId ?? '',
      month: (d) => (d.occurredOn ?? '').slice(0, 7),
    },
    totals: {
      amount: (d) => d.amount,
    },
  },
}

function readInput(input: unknown): IncidentReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as IncidentReportId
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

export function incidentReportQueryHandlers(table: ScopedTable<IncidentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, IncidentDto[]> = {
    query: ExportIncidents,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleIncident(ctx))).map(toIncident)
    },
  }
  async function run(input: IncidentReportInput, ctx: Parameters<typeof visibleIncident>[0]): Promise<IncidentReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<IncidentRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleIncident(ctx))).map(toIncident)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<IncidentReportInput, IncidentReportDto> = {
    query: RunIncidentReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<IncidentReportInput, IncidentReportDto> = {
    query: ExportIncidentReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
