/**
 * Muayeneler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportInspections,
  ExportInspectionReport,
  RunInspectionReport,
  type InspectionDto,
  type InspectionReportDto,
  type InspectionReportId,
  type InspectionReportInput,
} from '../contracts/index.ts'
import { toInspection } from './inspection.ts'
import type { InspectionRow } from './rows.ts'

const EXPORT = { permission: 'quality.inspection.export' } as const
const REPORT = { permission: 'quality.inspection.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: InspectionDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<InspectionRow>>>
  readonly groups: Readonly<Record<string, (d: InspectionDto) => string>>
  readonly totals: Readonly<Record<string, (d: InspectionDto) => ReportValue>>
}
const RULES: Readonly<Record<InspectionReportId, Rule>> = {
  'summary': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      trigger: (v) => ({ trigger: v }),
      supplierId: (v) => ({ supplier_id: v }),
      variantId: (v) => ({ variant_id: v }),
      planId: (v) => ({ plan_id: v }),
      status: (v) => ({ status: v }),
    },
    groups: {
      supplierId: (d) => d.supplierId ?? '',
      variantId: (d) => d.variantId,
      planId: (d) => d.planId,
      trigger: (d) => d.trigger ?? '',
      status: (d) => d.status,
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {
      qtyReceived: (d) => d.qtyReceived,
      qtyAccepted: (d) => d.qtyAccepted,
      qtyRejected: (d) => d.qtyRejected,
    },
  },
}

function readInput(input: unknown): InspectionReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as InspectionReportId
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

export function inspectionReportQueryHandlers(table: ScopedTable<InspectionRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, InspectionDto[]> = {
    query: ExportInspections,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toInspection)
    },
  }
  async function run(input: InspectionReportInput): Promise<InspectionReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<InspectionRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toInspection)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<InspectionReportInput, InspectionReportDto> = {
    query: RunInspectionReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<InspectionReportInput, InspectionReportDto> = {
    query: ExportInspectionReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
