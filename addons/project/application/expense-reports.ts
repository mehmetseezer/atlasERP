/**
 * Proje masrafları: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type TableWhere } from '@atlas/sdk'
import {
  ExportExpenses,
  ExportExpenseReport,
  RunExpenseReport,
  type ExpenseDto,
  type ExpenseReportDto,
  type ExpenseReportId,
  type ExpenseReportInput,
} from '../contracts/index.ts'
import { visibleItem, type Viewer } from './access.ts'
import { toExpense } from './expense.ts'
import type { ProjectAppTables, ExpenseRow } from './rows.ts'

const EXPORT = { permission: 'project.expense.export' } as const
const REPORT = { permission: 'project.expense.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ExpenseDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<ExpenseRow>>>
  readonly groups: Readonly<Record<string, (d: ExpenseDto) => string>>
  readonly totals: Readonly<Record<string, (d: ExpenseDto) => ReportValue>>
}
const RULES: Readonly<Record<ExpenseReportId, Rule>> = {
  'summary': {
    date: (d) => d.spentOn ?? '',
    filters: {
      status: (v) => ({ status: v }),
      projectId: (v) => ({ project_id: v }),
      billable: (v) => ({ billable: v === 'true' ? 1 : 0 }),
    },
    groups: {
      projectId: (d) => d.projectId,
      billable: (d) => String(d.billable),
      status: (d) => d.status,
      month: (d) => (d.spentOn ?? '').slice(0, 7),
    },
    totals: {
      amount: (d) => d.amount,
    },
  },
}

function readInput(input: unknown): ExpenseReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as ExpenseReportId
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

export function expenseReportQueryHandlers(t: ProjectAppTables) {
  const table = t.expenses
  const all: QueryHandlerRegistration<Record<string, never>, ExpenseDto[]> = {
    query: ExportExpenses,
    access: EXPORT,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toExpense)
    },
  }
  async function run(input: ExpenseReportInput, ctx: Viewer): Promise<ExpenseReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ExpenseRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toExpense)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<ExpenseReportInput, ExpenseReportDto> = {
    query: RunExpenseReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<ExpenseReportInput, ExpenseReportDto> = {
    query: ExportExpenseReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
