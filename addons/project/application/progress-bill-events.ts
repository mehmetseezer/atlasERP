/**
 * Hakedişler: olay tüketicilerinin iç komutları (üreten: atlas make:entity). Yalnızca sistem kimliği
 * çalıştırır; tüketiciler infrastructure/adapters/progress-bill-events.ts içindedir. Hata olayı geri alır ve
 * yeniden denetir; tükenen olay outbox:dead-letter listesine düşer.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { ProgressBillMachine } from '../contracts/index.ts'
import { applyProgressBillStep, ProgressBillApprovals, type ProgressBillActions } from './progress-bill.ts'
import type { ProjectAppTables } from './rows.ts'

const UPDATE = { permission: 'project.progress-bill.update' } as const
const RESOURCE = 'project.progress-bill'

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

export interface ProgressBillApprovalInput {
  readonly requestId: string
  readonly documentType: string
  readonly documentId: string
  readonly decision: 'granted' | 'rejected' | 'withdrawn'
  readonly reason?: string
}
export const ApplyProgressBillApproval = defineCommand<ProgressBillApprovalInput, void>('project.apply-progress-bill-approval.v1')

export function progressBillEventCommandHandlers(t: Pick<ProjectAppTables, 'progressBills'>, actions: ProgressBillActions) {
  const table = t.progressBills
  const approval: CommandHandlerRegistration<ProgressBillApprovalInput, void> = {
    command: ApplyProgressBillApproval,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      const row = await table.lockForUpdate({ id: input.documentId })
      const step = ProgressBillMachine.transitions.find((x) => ProgressBillApprovals[x.id] === input.documentType)
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!row || !step || row.status !== 'pending_approval' || row.approval_request_id !== input.requestId) return
      if (input.decision === 'granted') await applyProgressBillStep({ table, actions }, ctx, row, step.id, { approved: true })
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
