/**
 * Masraf talepleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/expense-panels.ts, görünüm resources/views/expenses/_panel.edge içindedir.
 */
import { numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ExpenseMachine } from '../contracts/index.ts'
import { toExpense, visibleExpense, type ExpenseRow } from './expense.ts'
import type { PeopleTables } from './rows.ts'
import { withExpenseTotals, type ExpenseLineRow } from './expense-line.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ExpensePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.expense.read */
export const FindExpensesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ExpensePanelRow[]>(
  'hr.find-expenses-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function expensePanelQueryHandlers(people: PeopleTables, table: ScopedTable<ExpenseRow>, lines: ScopedTable<ExpenseLineRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ExpensePanelRow[]> = {
    query: FindExpensesForPanel,
    access: { permission: 'hr.expense.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleExpense(ctx, people))).slice(0, LIMIT)
      return (await withExpenseTotals(lines, found)).map(toExpense).map((d) => ({
        id: d.id,
        cells: [d.number, d.subject, d.rejectReason, d.paymentNo, num(d.taxAmountTotal, 2), num(d.amountTotal, 2), ExpenseMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
