/**
 * İzin talepleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportLeaveRequests,
  ExportLeaveRequestReport,
  RunLeaveRequestReport,
  type LeaveRequestDto,
  type LeaveRequestReportDto,
  type LeaveRequestReportId,
  type LeaveRequestReportInput,
} from '../contracts/index.ts'
import { toLeaveRequest, type LeaveRequestRow } from './leave-request.ts'
import { visibleLeaveRequest } from './people.ts'
import type { PeopleTables } from './rows.ts'

const EXPORT = { permission: 'hr.leave-request.export' } as const
const REPORT = { permission: 'hr.leave-request.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: LeaveRequestDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<LeaveRequestRow>>>
  readonly groups: Readonly<Record<string, (d: LeaveRequestDto) => string>>
  readonly totals: Readonly<Record<string, (d: LeaveRequestDto) => ReportValue>>
  /** Rapora giren durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
const RULES: Readonly<Record<LeaveRequestReportId, Rule>> = {
  'usage': {
    date: (d) => d.startDate ?? '',
    filters: {
      status: (v) => ({ status: v }),
      employeeId: (v) => ({ employee_id: v }),
      typeId: (v) => ({ type_id: v }),
    },
    groups: {
      employeeId: (d) => d.employeeId,
      typeId: (d) => d.typeId,
      month: (d) => (d.startDate ?? '').slice(0, 7),
    },
    totals: {
      days: (d) => d.days,
    },
    states: ['approved'],
  },
}

function readInput(input: unknown): LeaveRequestReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(usage)$/ }) ?? '') as LeaveRequestReportId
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

export function leaveRequestReportQueryHandlers(t: PeopleTables & { readonly leaveRequests: ScopedTable<LeaveRequestRow> }) {
  const table = t.leaveRequests
  const all: QueryHandlerRegistration<Record<string, never>, LeaveRequestDto[]> = {
    query: ExportLeaveRequests,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleLeaveRequest(ctx, t))).map(toLeaveRequest)
    },
  }
  async function run(input: LeaveRequestReportInput, ctx: Parameters<typeof visibleLeaveRequest>[0]): Promise<LeaveRequestReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<LeaveRequestRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleLeaveRequest(ctx, t))).map(toLeaveRequest).filter((d) => !rule.states || rule.states.includes(d.status))
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<LeaveRequestReportInput, LeaveRequestReportDto> = {
    query: RunLeaveRequestReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<LeaveRequestReportInput, LeaveRequestReportDto> = {
    query: ExportLeaveRequestReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
