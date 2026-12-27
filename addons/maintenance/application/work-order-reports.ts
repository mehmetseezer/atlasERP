/**
 * Bakım iş emirleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type TableWhere } from '@atlas/sdk'
import {
  ExportWorkOrders,
  ExportWorkOrderReport,
  RunWorkOrderReport,
  type WorkOrderDto,
  type WorkOrderReportDto,
  type WorkOrderReportId,
  type WorkOrderReportInput,
} from '../contracts/index.ts'
import { visibleWorkOrder } from './access.ts'
import type { MaintenanceTables } from './tables.ts'
import { toWorkOrder, type WorkOrderRow } from './work-order-row.ts'

const EXPORT = { permission: 'maintenance.work-order.export' } as const
const REPORT = { permission: 'maintenance.work-order.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: WorkOrderDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<WorkOrderRow>>>
  readonly groups: Readonly<Record<string, (d: WorkOrderDto) => string>>
  readonly totals: Readonly<Record<string, (d: WorkOrderDto) => ReportValue>>
}
const RULES: Readonly<Record<WorkOrderReportId, Rule>> = {
  'summary': {
    date: (d) => d.plannedStart ?? '',
    filters: {
      equipmentId: (v) => ({ equipment_id: v }),
      type: (v) => ({ type: v }),
      teamId: (v) => ({ team_id: v }),
      technicianId: (v) => ({ technician_id: v }),
      failureCodeId: (v) => ({ failure_code_id: v }),
      status: (v) => ({ status: v }),
    },
    groups: {
      equipmentId: (d) => d.equipmentId,
      type: (d) => d.type,
      teamId: (d) => d.teamId ?? '',
      technicianId: (d) => d.technicianId ?? '',
      failureCodeId: (d) => d.failureCodeId ?? '',
      status: (d) => d.status,
      month: (d) => (d.plannedStart ?? '').slice(0, 7),
    },
    totals: {
      downtimeMinutes: (d) => d.downtimeMinutes,
      laborMinutes: (d) => d.laborMinutes,
      laborCost: (d) => d.laborCost,
      partsCost: (d) => d.partsCost,
    },
  },
}

function readInput(input: unknown): WorkOrderReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as WorkOrderReportId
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

export function workOrderReportQueryHandlers(t: MaintenanceTables) {
  const table = t.workOrders
  const all: QueryHandlerRegistration<Record<string, never>, WorkOrderDto[]> = {
    query: ExportWorkOrders,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleWorkOrder(ctx, t))).map(toWorkOrder)
    },
  }
  async function run(input: WorkOrderReportInput, ctx: Parameters<typeof visibleWorkOrder>[0]): Promise<WorkOrderReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<WorkOrderRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleWorkOrder(ctx, t))).map(toWorkOrder)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<WorkOrderReportInput, WorkOrderReportDto> = {
    query: RunWorkOrderReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<WorkOrderReportInput, WorkOrderReportDto> = {
    query: ExportWorkOrderReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
