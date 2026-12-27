/** Bilet satırı: numara serisi, DTO dönüşümü ve geçmişteki alan farkı (ticket.ts'ten ayrıldı; kurallar da kullanır). */
import { translated } from '@atlas/kernel'
import { auditDiff } from '@atlas/sdk'
import type { TicketChannel, TicketDto, TicketPriority, TicketStatus } from '../contracts/index.ts'
import type { TicketRow } from './rows.ts'

/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const TicketSequence = translated({
  code: 'helpdesk.ticket',
  pattern: 'DST-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Bilet',
} as const)


export function toTicket(r: TicketRow): TicketDto {
  return {
    id: r.id,
    number: r.number,
    subject: r.subject,
    description: r.description,
    channel: r.channel as TicketChannel,
    partnerId: r.partner_id,
    requesterName: r.requester_name,
    requesterEmail: r.requester_email,
    categoryId: r.category_id,
    priority: r.priority as TicketPriority | null,
    teamId: r.team_id,
    assigneeId: r.assignee_id,
    tags: r.tags,
    relatedTicketId: r.related_ticket_id,
    status: r.status as TicketStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Geçmişte görünen alan farkı */
export const ticketChanges = (before: TicketRow, after: TicketRow) =>
  auditDiff({ ...toTicket(before) }, { ...toTicket(after) }, ['subject', 'description', 'channel', 'partnerId', 'requesterName', 'requesterEmail', 'categoryId', 'priority', 'teamId', 'assigneeId', 'tags', 'relatedTicketId', 'status'])
