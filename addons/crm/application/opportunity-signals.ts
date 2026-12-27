/**
 * Fırsatlar: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { OpportunityStageChangedV1, OpportunityWonV1, OpportunityLostV1, type OpportunityDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type OpportunitySignal = 'create' | 'update' | 'quote' | 'win' | 'lose' | 'reopen'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: OpportunityDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.name].filter(Boolean).join(' · '),
      link: `/crm/opportunities/${record.id}`,
      resource: { type: 'crm.opportunity', id: record.id },
    })
}

export async function signalOpportunity(ctx: HandlerContext, on: OpportunitySignal, after: OpportunityDto, before?: OpportunityDto): Promise<void> {
  if (before && before.stageId !== after.stageId)
    ctx.publish(OpportunityStageChangedV1, { opportunityId: after.id, from: before.stageId, to: after.stageId }, { aggregateId: after.id })
  if (on === 'win')
    ctx.publish(OpportunityWonV1, { opportunityId: after.id, partnerId: after.partnerId, ...(after.expectedRevenue !== null ? { expectedRevenue: after.expectedRevenue } : {}) }, { aggregateId: after.id })
  if (on === 'lose')
    ctx.publish(OpportunityLostV1, { opportunityId: after.id, partnerId: after.partnerId, ...(after.expectedRevenue !== null ? { expectedRevenue: after.expectedRevenue } : {}), ...(after.lostReasonId !== null ? { lostReasonId: after.lostReasonId } : {}) }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.ownerId], 'crm.opportunity-assigned', sourceText('Size yeni fırsat atandı'), after)
  if (before && before.ownerId !== after.ownerId) await notify(ctx, [before.ownerId, after.ownerId], 'crm.opportunity-owner-changed', sourceText('Fırsatın sahibi değişti'), after)
}
