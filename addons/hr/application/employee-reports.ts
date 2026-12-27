/**
 * Personeller: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type TableWhere } from '@atlas/sdk'
import {
  ExportEmployees,
  ExportEmployeeReport,
  RunEmployeeReport,
  type EmployeeDto,
  type EmployeeReportDto,
  type EmployeeReportId,
  type EmployeeReportInput,
} from '../contracts/index.ts'
import { toEmployee, type EmployeeRow } from './employee.ts'
import { visibleEmployee } from './people.ts'
import type { PeopleTables } from './rows.ts'

const EXPORT = { permission: 'hr.employee.export' } as const
const REPORT = { permission: 'hr.employee.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: EmployeeDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<EmployeeRow>>>
  readonly groups: Readonly<Record<string, (d: EmployeeDto) => string>>
  readonly totals: Readonly<Record<string, (d: EmployeeDto) => ReportValue>>
}
const RULES: Readonly<Record<EmployeeReportId, Rule>> = {
  'headcount': {
    date: (d) => d.hiredOn ?? '',
    filters: {
      stage: (v) => ({ stage: v }),
      departmentId: (v) => ({ department_id: v }),
      positionId: (v) => ({ position_id: v }),
      managerId: (v) => ({ manager_id: v }),
    },
    groups: {
      departmentId: (d) => d.departmentId ?? '',
      positionId: (d) => d.positionId ?? '',
      stage: (d) => d.stage ?? '',
      month: (d) => (d.hiredOn ?? '').slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): EmployeeReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(headcount)$/ }) ?? '') as EmployeeReportId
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

export function employeeReportQueryHandlers(t: PeopleTables) {
  const table = t.employees
  const all: QueryHandlerRegistration<Record<string, never>, EmployeeDto[]> = {
    query: ExportEmployees,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleEmployee(ctx, t))).map(toEmployee)
    },
  }
  async function run(input: EmployeeReportInput, ctx: Parameters<typeof visibleEmployee>[0]): Promise<EmployeeReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<EmployeeRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleEmployee(ctx, t))).map(toEmployee)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<EmployeeReportInput, EmployeeReportDto> = {
    query: RunEmployeeReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<EmployeeReportInput, EmployeeReportDto> = {
    query: ExportEmployeeReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
