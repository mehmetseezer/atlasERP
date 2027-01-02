/**
 * Adaylar: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { LeadCreatedV1, LeadConvertedV1, type LeadDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type LeadSignal = 'create' | 'update' | 'contact' | 'qualify' | 'convert' | 'disqualify'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: LeadDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.title].filter(Boolean).join(' · '),
      link: `/crm/leads/${record.id}`,
      resource: { type: 'crm.lead', id: record.id },
    })
}

export async function signalLead(ctx: HandlerContext, on: LeadSignal, after: LeadDto, before?: LeadDto, options: { readonly quiet?: boolean } = {}): Promise<void> {
  if (on === 'create')
    ctx.publish(LeadCreatedV1, { leadId: after.id, title: after.title, companyName: after.companyName, ...(after.email ? { email: after.email } : {}), ...(after.phone ? { phone: after.phone } : {}), ...(after.sourceId !== null ? { sourceId: after.sourceId } : {}) }, { aggregateId: after.id })
  if (on === 'convert')
    ctx.publish(LeadConvertedV1, { leadId: after.id, ...(after.partnerId !== null ? { partnerId: after.partnerId } : {}), ...(after.opportunityId !== null ? { opportunityId: after.opportunityId } : {}) }, { aggregateId: after.id })
  if (on === 'create' && !options.quiet) await notify(ctx, [after.ownerId], 'crm.lead-assigned', sourceText('Size yeni aday atandı'), after)
  if (before && before.ownerId !== after.ownerId) await notify(ctx, [before.ownerId, after.ownerId], 'crm.lead-owner-changed', sourceText('Adayın sahibi değişti'), after)
}
