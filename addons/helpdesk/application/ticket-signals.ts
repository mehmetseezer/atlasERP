/**
 * Biletler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { TicketClosedV1, TicketCreatedV1, TicketResolvedV1, type TicketDto } from '../contracts/index.ts'
import type { HelpdeskTables } from './tables.ts'

/** E-postanın değiştirdiği bilet 'email' ile gelir. Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type TicketSignal = 'create' | 'update' | 'take' | 'wait' | 'resume' | 'resolve' | 'reopen' | 'close' | 'cancel' | 'reply' | 'email' | 'merge'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: TicketDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.subject].filter(Boolean).join(' · '),
      link: `/helpdesk/tickets/${record.id}`,
      resource: { type: 'helpdesk.ticket', id: record.id },
    })
}

export async function signalTicket(t: Pick<HelpdeskTables, 'teams'>, ctx: HandlerContext, on: TicketSignal, after: TicketDto, before?: TicketDto): Promise<void> {
  if (on === 'create')
    ctx.publish(TicketCreatedV1, { ticketId: after.id, number: after.number, channel: after.channel, ...(after.partnerId !== null ? { partnerId: after.partnerId } : {}), ...(after.priority !== null ? { priority: after.priority } : {}) }, { aggregateId: after.id })
  const partner = after.partnerId !== null ? { partnerId: after.partnerId } : {}
  if (before && before.status !== after.status) {
    if (after.status === 'resolved') ctx.publish(TicketResolvedV1, { ticketId: after.id, ...partner }, { aggregateId: after.id })
    if (after.status === 'closed') ctx.publish(TicketClosedV1, { ticketId: after.id, ...partner }, { aggregateId: after.id })
  }
  if (on === 'create' && after.assigneeId) await notify(ctx, [after.assigneeId], 'helpdesk.ticket-assigned', sourceText('Size yeni bilet atandı'), after)
  // Sahipsiz gelen bileti ekip lideri dağıtır
  if (on === 'create' && !after.assigneeId && after.teamId) await notify(ctx, [(await t.teams.findOne({ id: after.teamId }))?.lead_user_id ?? null], 'helpdesk.ticket-unassigned', sourceText('Ekibinize atanmamış bilet geldi'), after)
  if (before && before.assigneeId !== after.assigneeId) await notify(ctx, [before.assigneeId, after.assigneeId], 'helpdesk.ticket-reassigned', sourceText('Biletin sorumlusu değişti'), after)
}
