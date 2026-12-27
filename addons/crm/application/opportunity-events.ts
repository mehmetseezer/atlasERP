/**
 * Fırsatlar: olay tüketicilerinin iç komutları (üreten: atlas make:entity). Yalnızca sistem kimliği
 * çalıştırır; tüketiciler infrastructure/adapters/opportunity-events.ts içindedir. Hata olayı geri alır ve
 * yeniden denetir; tükenen olay outbox:dead-letter listesine düşer.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { OpportunityMachine } from '../contracts/index.ts'
import { opportunityChanges, toOpportunity, applyOpportunityStep, missingOpportunityFields, type OpportunityActions, type OpportunityRow, type OpportunityTransitionId } from './opportunity.ts'
import { signalOpportunity } from './opportunity-signals.ts'
import type { OpportunityLineRow } from './opportunity-line.ts'

const UPDATE = { permission: 'crm.opportunity.update' } as const
const RESOURCE = 'crm.opportunity'

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

export interface OpportunityEventInput {
  /** Olayın adı; etkinlik notunda görünür */
  readonly event: string
  readonly where: Partial<OpportunityRow>
  readonly set: Partial<OpportunityRow>
  readonly transition?: OpportunityTransitionId
}
export const ApplyOpportunityEvent = defineCommand<OpportunityEventInput, void>('crm.apply-opportunity-event.v1')

export function opportunityEventCommandHandlers(table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>, actions: OpportunityActions) {
  const event: CommandHandlerRegistration<OpportunityEventInput, void> = {
    command: ApplyOpportunityEvent,
    access: UPDATE,
    async handle(input, ctx) {
      assertSystem(ctx)
      for (const { id } of await table.find(input.where)) {
        const row = await table.lockForUpdate({ id })
        if (!row) continue
        let current = row
        if (Object.keys(input.set).length) {
          const patch = { ...input.set, updated_at: ctx.now().toISOString() }
          const version = await table.updateVersioned({ id }, row.version, patch)
          current = { ...row, ...patch, version }
          await signalOpportunity(ctx, 'update', toOpportunity(current), toOpportunity(row))
        }
        if (input.transition) {
          const step = OpportunityMachine.transitions.find((t) => t.id === input.transition)!
          // Geç ya da ikinci kez gelen olay: kayıt geçişin kaynağında değilse durum değişmez.
          const missing = (step.from as readonly string[]).includes(current.status) ? missingOpportunityFields(current, step.id) : []
          if ((step.from as readonly string[]).includes(current.status) && !missing.length)
            current = await applyOpportunityStep({ table, lines, actions }, ctx, current, step.id)
          else if (current.status !== step.to)
            await ctx.activity.note(RESOURCE, id, `${input.event} geldi; "${step.label}" ${missing.length ? sourceText('yapılamadı; boş alanlar: {missing}', { missing: missing.join(', ') }) : sourceText('bu durumda yapılamadı')}.`)
        }
        ctx.audit.resource(RESOURCE, id, opportunityChanges(row, current))
      }
    },
  }
  return [event]
}
