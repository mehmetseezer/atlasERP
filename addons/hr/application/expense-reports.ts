/**
 * Masraf talepleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportExpenses,
  ExportExpenseReport,
  RunExpenseReport,
  type ExpenseDto,
  type ExpenseReportDto,
  type ExpenseReportId,
  type ExpenseReportInput,
} from '../contracts/index.ts'
import { toExpense, visibleExpense, type ExpenseRow } from './expense.ts'
import type { PeopleTables } from './rows.ts'
import { withExpenseTotals, type ExpenseLineRow } from './expense-line.ts'

const EXPORT = { permission: 'hr.expense.export' } as const
const REPORT = { permission: 'hr.expense.report' } as const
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
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      status: (v) => ({ status: v }),
      employeeId: (v) => ({ employee_id: v }),
    },
    groups: {
      employeeId: (d) => d.employeeId,
      status: (d) => d.status,
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {
      taxAmountTotal: (d) => d.taxAmountTotal,
      amountTotal: (d) => d.amountTotal,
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

export function expenseReportQueryHandlers(people: PeopleTables, table: ScopedTable<ExpenseRow>, lines: ScopedTable<ExpenseLineRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ExpenseDto[]> = {
    query: ExportExpenses,
    access: EXPORT,
    async handle(_input, ctx) {
      return (await withExpenseTotals(lines, (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleExpense(ctx, people)))).map(toExpense)
    },
  }
  async function run(input: ExpenseReportInput, ctx: Parameters<typeof visibleExpense>[0]): Promise<ExpenseReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ExpenseRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await withExpenseTotals(lines, (await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleExpense(ctx, people)))).map(toExpense)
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
