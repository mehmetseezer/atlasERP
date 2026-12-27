/**
 * İstihdam dönemleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportEmployments,
  ExportEmploymentReport,
  RunEmploymentReport,
  type EmploymentDto,
  type EmploymentReportDto,
  type EmploymentReportId,
  type EmploymentReportInput,
} from '../contracts/index.ts'
import { toEmployment, type EmploymentRow } from './employment.ts'

const EXPORT = { permission: 'hr.employment.export' } as const
const REPORT = { permission: 'hr.employment.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: EmploymentDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<EmploymentRow>>>
  readonly groups: Readonly<Record<string, (d: EmploymentDto) => string>>
  readonly totals: Readonly<Record<string, (d: EmploymentDto) => ReportValue>>
}
const RULES: Readonly<Record<EmploymentReportId, Rule>> = {
  'turnover': {
    date: (d) => d.startDate ?? '',
    filters: {
      status: (v) => ({ status: v }),
      departmentId: (v) => ({ department_id: v }),
      positionId: (v) => ({ position_id: v }),
      terminationCodeId: (v) => ({ termination_code_id: v }),
    },
    groups: {
      departmentId: (d) => d.departmentId,
      positionId: (d) => d.positionId,
      terminationCodeId: (d) => d.terminationCodeId ?? '',
      status: (d) => d.status,
      month: (d) => (d.startDate ?? '').slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): EmploymentReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(turnover)$/ }) ?? '') as EmploymentReportId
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

export function employmentReportQueryHandlers(table: ScopedTable<EmploymentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, EmploymentDto[]> = {
    query: ExportEmployments,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toEmployment)
    },
  }
  async function run(input: EmploymentReportInput): Promise<EmploymentReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<EmploymentRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toEmployment)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<EmploymentReportInput, EmploymentReportDto> = {
    query: RunEmploymentReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<EmploymentReportInput, EmploymentReportDto> = {
    query: ExportEmploymentReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
