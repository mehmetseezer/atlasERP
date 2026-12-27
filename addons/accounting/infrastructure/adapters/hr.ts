/** hr sözleşmeleri (isteğe bağlı bağımlılık, ADR-0047): onaylanan personel masrafının ve iptalinin çözülmesi. */
import { sourceText } from '@atlas/kernel'
import type { EventDefinition } from '@atlas/sdk'
import { ExpenseApprovedV1, ExpenseCancelledV1, parseExpenseApprovedV1, parseExpenseCancelledV1 } from '@atlas/addon-hr/contracts'
import type { SourceEventReader } from './reader.ts'

export const EXPENSE_READERS: readonly SourceEventReader[] = [
  [
    ExpenseApprovedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseExpenseApprovedV1(raw)
      return { kind: 'expense', payload, source: { type: 'expense', id: payload.expenseId, no: payload.number, date: payload.date } }
    },
  ],
  [
    ExpenseCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { expenseId: id, number: no, date } = parseExpenseCancelledV1(raw)
      return { kind: 'cancelled', reason: sourceText('Masraf talebi iptal edildi'), source: { type: 'expense', id, no, date } }
    },
  ],
]
