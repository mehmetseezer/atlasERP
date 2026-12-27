/**
 * Zaman kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportTimesheets,
  ExportTimesheetReport,
  RunTimesheetReport,
  type TimesheetDto,
  type TimesheetReportDto,
  type TimesheetReportId,
  type TimesheetReportInput,
} from '../contracts/index.ts'
import { toTimesheet } from './timesheet.ts'
import { visibleTimesheet } from './access.ts'
import type { AccessTables, TimesheetRow } from './rows.ts'

const EXPORT = { permission: 'project.timesheet.export' } as const
const REPORT = { permission: 'project.timesheet.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: TimesheetDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<TimesheetRow>>>
  readonly groups: Readonly<Record<string, (d: TimesheetDto) => string>>
  readonly totals: Readonly<Record<string, (d: TimesheetDto) => ReportValue>>
}
const RULES: Readonly<Record<TimesheetReportId, Rule>> = {
  'time': {
    date: (d) => d.workDate ?? '',
    filters: {
      status: (v) => ({ status: v }),
      projectId: (v) => ({ project_id: v }),
      userId: (v) => ({ user_id: v }),
      billable: (v) => ({ billable: v === 'true' ? 1 : 0 }),
    },
    groups: {
      userId: (d) => d.userId,
      projectId: (d) => d.projectId,
      billable: (d) => String(d.billable),
      status: (d) => d.status,
      month: (d) => (d.workDate ?? '').slice(0, 7),
    },
    totals: {
      hours: (d) => d.hours,
    },
  },
}

function readInput(input: unknown): TimesheetReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(time)$/ }) ?? '') as TimesheetReportId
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

export function timesheetReportQueryHandlers(t: AccessTables & { readonly timesheets: ScopedTable<TimesheetRow> }) {
  const table = t.timesheets
  const all: QueryHandlerRegistration<Record<string, never>, TimesheetDto[]> = {
    query: ExportTimesheets,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleTimesheet(ctx, t))).map(toTimesheet)
    },
  }
  async function run(input: TimesheetReportInput, ctx: Parameters<typeof visibleTimesheet>[0]): Promise<TimesheetReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<TimesheetRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleTimesheet(ctx, t))).map(toTimesheet)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<TimesheetReportInput, TimesheetReportDto> = {
    query: RunTimesheetReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<TimesheetReportInput, TimesheetReportDto> = {
    query: ExportTimesheetReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
