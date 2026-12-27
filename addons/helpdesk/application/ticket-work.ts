/** Birleştirilen biletin asıl kaydı ve anket yanıtının yazılması; gelen e-posta ile ekran ortak kullanır. */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import type { SurveyAnswer } from '../domain/survey.ts'
import type { TicketRow } from './rows.ts'
import type { HelpdeskTables } from './tables.ts'

const LOW_SCORE = 2

/** Birleştirilmiş bilete yazılan ileti asıl bilete gider; asıl bilet de birleştirildiyse zincir izlenir. */
export async function survivor(t: Pick<HelpdeskTables, 'tickets'>, ticket: TicketRow): Promise<TicketRow> {
  let row = ticket
  for (const seen = new Set<string>(); row.merged_into_id && !seen.has(row.id); ) {
    seen.add(row.id)
    const next = await t.tickets.findOne({ id: row.merged_into_id })
    if (!next) break
    row = next
  }
  return row
}

/** Puanı bilete yazar; düşük puan temsilciye ve ekip liderine bildirilir. */
export async function keepAnswer(t: Pick<HelpdeskTables, 'tickets' | 'teams'>, ctx: HandlerContext, ticket: TicketRow, answer: SurveyAnswer): Promise<void> {
  await t.tickets.update({ id: ticket.id }, { csat_score: answer.score, csat_comment: answer.comment, csat_at: ctx.now().toISOString() })
  ctx.audit.resource('helpdesk.ticket', ticket.id)
  if (answer.score > LOW_SCORE) return
  const lead = ticket.team_id ? (await t.teams.findOne({ id: ticket.team_id }))?.lead_user_id : null
  const users = [...new Set([ticket.assignee_id, lead].filter((x): x is string => !!x))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind: 'helpdesk.low-score',
      title: sourceText('Müşteri düşük puan verdi: {score} / 5', { score: answer.score }),
      body: `${ticket.number} · ${ticket.subject}`,
      link: `/helpdesk/tickets/${ticket.id}`,
      resource: { type: 'helpdesk.ticket', id: ticket.id },
    })
}
