/**
 * Bordro dönemleri: olay tüketicilerinin iç komutları (üreten: atlas make:entity). Yalnızca sistem kimliği
 * çalıştırır; tüketiciler infrastructure/adapters/period-events.ts içindedir. Hata olayı geri alır ve
 * yeniden denetir; tükenen olay outbox:dead-letter listesine düşer.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { PeriodMachine } from '../contracts/index.ts'
import { applyPeriodStep, PeriodApprovals, type PeriodActions, type PeriodRow, type PeriodSteps } from './period.ts'

const UPDATE = { permission: 'payroll.period.update' } as const
const RESOURCE = 'payroll.period'

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

export interface PeriodApprovalInput {
  readonly requestId: string
  readonly documentType: string
  readonly documentId: string
  readonly decision: 'granted' | 'rejected' | 'withdrawn'
  readonly reason?: string
}
export const ApplyPeriodApproval = defineCommand<PeriodApprovalInput, void>('payroll.apply-period-approval.v1')

export function periodEventCommandHandlers(table: ScopedTable<PeriodRow>, actions: PeriodActions, steps: PeriodSteps) {
  const approval: CommandHandlerRegistration<PeriodApprovalInput, void> = {
    command: ApplyPeriodApproval,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      const row = await table.lockForUpdate({ id: input.documentId })
      const step = PeriodMachine.transitions.find((t) => PeriodApprovals[t.id] === input.documentType)
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!row || !step || row.status !== 'pending_approval' || row.approval_request_id !== input.requestId) return
      if (input.decision === 'granted') await applyPeriodStep({ table, actions, steps }, ctx, row, step.id, { approved: true })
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
