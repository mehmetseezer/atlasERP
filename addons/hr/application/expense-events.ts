/**
 * Masraf talepleri: olay tüketicilerinin iç komutları (üreten: atlas make:entity). Yalnızca sistem kimliği
 * çalıştırır; tüketiciler infrastructure/adapters/expense-events.ts içindedir. Hata olayı geri alır ve
 * yeniden denetir; tükenen olay outbox:dead-letter listesine düşer.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { ExpenseMachine } from '../contracts/index.ts'
import { applyExpenseStep, ExpenseApprovals, type ExpenseActions, type ExpenseRow } from './expense.ts'
import type { ExpenseLineRow } from './expense-line.ts'
import type { StaffTables } from './rows.ts'

const UPDATE = { permission: 'hr.expense.update' } as const
const RESOURCE = 'hr.expense'

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

export interface ExpenseApprovalInput {
  readonly requestId: string
  readonly documentType: string
  readonly documentId: string
  readonly decision: 'granted' | 'rejected' | 'withdrawn'
  readonly reason?: string
}
export const ApplyExpenseApproval = defineCommand<ExpenseApprovalInput, void>('hr.apply-expense-approval.v1')

export function expenseEventCommandHandlers(people: StaffTables, table: ScopedTable<ExpenseRow>, lines: ScopedTable<ExpenseLineRow>, actions: ExpenseActions) {
  const approval: CommandHandlerRegistration<ExpenseApprovalInput, void> = {
    command: ApplyExpenseApproval,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      const row = await table.lockForUpdate({ id: input.documentId })
      const step = ExpenseMachine.transitions.find((t) => ExpenseApprovals[t.id] === input.documentType)
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!row || !step || row.status !== 'pending_approval' || row.approval_request_id !== input.requestId) return
      if (input.decision === 'granted') await applyExpenseStep({ people, table, lines, actions }, ctx, row, step.id, { approved: true })
      else {
        const text = input.decision === 'rejected' ? sourceText('Onay reddedildi') : sourceText('Onay talebi geri çekildi')
        const note = input.reason ? `${text}: ${input.reason}` : `${text}.`
        await table.updateVersioned({ id: row.id }, row.version, {
          status: step.from[0],
          approval_request_id: null,
          approval_note: note,
          updated_at: ctx.now().toISOString(),
        })
        await ctx.activity.note(RESOURCE, row.id, note)
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }
  return [approval]
}
