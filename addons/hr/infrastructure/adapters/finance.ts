/**
 * finance opsiyonel bağımlılığı (ADR-0047): onaylanan masraf için ödeme talebini HR'ın kendi olayı açar; onaylayan
 * yöneticinin finans izni gerekmez. Talep finansta ödenince masraf "Ödendi" olur, ödeme fişi iptal edilirse geri döner.
 */
import type { SubscriberRegistry } from '@atlas/sdk'
import {
  CancelPaymentRequest,
  CashEntryCancelledV1,
  CashEntryPostedV1,
  CreatePaymentRequest,
  ListPaymentRequests,
  parseCashEntryCancelledV1,
  parseCashEntryPostedV1,
} from '@atlas/addon-finance/contracts'
import { ExpenseApprovedV1, ExpenseCancelledV1, GetEmployee, GetHrSettings, parseExpenseApprovedV1, parseExpenseCancelledV1 } from '../../contracts/index.ts'
import { MarkExpensesPaid, ReopenExpenses } from '../../application/expense-payment.ts'
import { addDays } from '../../domain/leave.ts'

const SOURCE = 'hr.expense'

export function registerExpensePayments(subscribe: SubscriberRegistry, financeReady: () => boolean): void {
  subscribe.register({
    name: 'hr.expense-payment-request',
    event: ExpenseApprovedV1,
    async handle({ payload }, ctx) {
      if (!financeReady()) return
      const e = parseExpenseApprovedV1(payload)
      const [employee, settings] = await Promise.all([ctx.queries.ask(GetEmployee, { id: e.employeeId }), ctx.queries.ask(GetHrSettings, {})])
      await ctx.commands.dispatch(CreatePaymentRequest, {
        sourceType: SOURCE,
        sourceId: e.expenseId,
        sourceNo: e.number,
        payeeName: employee.name,
        amount: e.amount,
        dueDate: addDays(e.date, settings.expensePaymentDays),
        description: 'Personel masrafı',
      })
    },
  })
  subscribe.register({
    name: 'hr.expense-payment-withdraw',
    event: ExpenseCancelledV1,
    async handle({ payload }, ctx) {
      if (financeReady()) await ctx.commands.dispatch(CancelPaymentRequest, { sourceType: SOURCE, sourceId: parseExpenseCancelledV1(payload).expenseId })
    },
  })
  subscribe.register({
    name: 'hr.expense-paid',
    event: CashEntryPostedV1,
    async handle({ payload }, ctx) {
      const e = parseCashEntryPostedV1(payload)
      // Birden çok modülün talebini ödeyen fişte requestedBy yoktur; talepler fişin kimliğiyle ayrılır.
      if (e.type !== 'out' || (e.requestedBy && e.requestedBy !== 'hr')) return
      const paid = await ctx.queries.ask(ListPaymentRequests, { status: 'paid' })
      const ids = paid.filter((p) => p.sourceType === SOURCE && p.cashEntryId === e.entryId).map((p) => p.sourceId)
      if (ids.length) await ctx.commands.dispatch(MarkExpensesPaid, { ids, paymentNo: e.entryNo })
    },
  })
  subscribe.register({
    name: 'hr.expense-payment-cancelled',
    event: CashEntryCancelledV1,
    async handle({ payload }, ctx) {
      const e = parseCashEntryCancelledV1(payload)
      if (e.type === 'out') await ctx.commands.dispatch(ReopenExpenses, { paymentNo: e.entryNo })
    },
  })
}
