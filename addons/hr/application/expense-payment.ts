/** Masrafın ödenmesi finansta olur; bu iç komutlar yalnızca finans olaylarıyla çalışır. */
import { AuthorizationError, __ } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { expenseChanges } from './expense.ts'
import { announceExpense } from './expense-rules.ts'
import type { ExpenseRow, StaffTables } from './rows.ts'

export const MarkExpensesPaid = defineCommand<{ readonly ids: readonly string[]; readonly paymentNo: string }, void>('hr.mark-expenses-paid.v1')
/** Ödeme fişi iptal edildi: masraf yeniden ödenecek olur. */
export const ReopenExpenses = defineCommand<{ readonly paymentNo: string }, void>('hr.reopen-expenses.v1')

const PAY = { permission: 'hr.expense.pay' } as const

export function expensePaymentHandlers(t: StaffTables) {
  async function write(ctx: HandlerContext, before: ExpenseRow, values: Partial<ExpenseRow>): Promise<ExpenseRow> {
    const patch = { ...values, updated_at: ctx.now().toISOString() }
    const version = await t.expenses.updateVersioned({ id: before.id }, before.version, patch)
    const after = { ...before, ...patch, version }
    ctx.audit.resource('hr.expense', before.id, expenseChanges(before, after))
    return after
  }
  const assertSystem = (ctx: HandlerContext) => {
    if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca finans olaylarına açıktır.'))
  }
  const paid: CommandHandlerRegistration<{ ids: readonly string[]; paymentNo: string }, void> = {
    command: MarkExpensesPaid,
    access: PAY,
    async handle({ ids, paymentNo }, ctx) {
      assertSystem(ctx)
      for (const id of ids) {
        const row = await t.expenses.lockForUpdate({ id })
        if (row?.status !== 'approved') continue
        await announceExpense(t, ctx, 'pay', await write(ctx, row, { status: 'paid', payment_no: paymentNo }), row)
      }
    },
  }
  const reopen: CommandHandlerRegistration<{ paymentNo: string }, void> = {
    command: ReopenExpenses,
    access: PAY,
    async handle({ paymentNo }, ctx) {
      assertSystem(ctx)
      for (const row of await t.expenses.find({ status: 'paid', payment_no: paymentNo })) await write(ctx, row, { status: 'approved', payment_no: '' })
    },
  }
  return [paid, reopen]
}
