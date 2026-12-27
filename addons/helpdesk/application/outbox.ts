/** Müşteriye gidecek iletinin yazılması; gönderim arka plan işindedir (mail-jobs.ts). */
import { sourceText } from '@atlas/kernel'
import { defineJob, type HandlerContext } from '@atlas/sdk'
import { surveyText } from '../domain/survey.ts'
import type { MailboxRow } from './mailbox.ts'
import type { MessageRow, TicketRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import type { HelpdeskTables } from './tables.ts'

export const SendMessageJob = defineJob<{ messageId: string }>('helpdesk.send-message')
export const NO_MAILBOX = sourceText('Etkin destek e-posta adresi yok; Kurulum > E-posta adresleri ekranından ekleyin.')

/** Biletin geldiği adres; yoksa ekibin adresi, o da yoksa ilk etkin adres. */
export async function mailboxOf(t: Pick<HelpdeskTables, 'mailboxes'>, ticket: TicketRow): Promise<MailboxRow | undefined> {
  const active = await t.mailboxes.find({ active: 1 }, { orderBy: [['address', 'asc']] })
  return active.find((m) => m.id === ticket.mailbox_id) ?? active.find((m) => m.team_id !== null && m.team_id === ticket.team_id) ?? active[0]
}

export type NewMessage = Pick<MessageRow, 'author_type' | 'body'> & Partial<Omit<MessageRow, 'id' | 'company_id' | 'ticket_id' | 'created_at'>>
export async function addMessage(t: Pick<HelpdeskTables, 'messages'>, ctx: HandlerContext, ticket: TicketRow, given: NewMessage): Promise<MessageRow> {
  const row: MessageRow = {
    author_id: null,
    author_name: '',
    author_email: '',
    is_internal: 0,
    attachments: '',
    email_message_id: null,
    delivery: 'none',
    delivery_error: '',
    ...given,
    id: ctx.newId(),
    company_id: ticket.company_id,
    ticket_id: ticket.id,
    created_at: ctx.now().toISOString(),
  }
  await t.messages.insert(row)
  return row
}

/** Müşteriye görünen iletiyi yazar ve e-postasını kuyruğa alır. E-posta adresi olmayan talepte ileti yalnızca bilette kalır. */
export async function sendToCustomer(t: Pick<HelpdeskTables, 'messages' | 'mailboxes'>, ctx: HandlerContext, ticket: TicketRow, given: NewMessage): Promise<MessageRow> {
  if (!ticket.requester_email) return addMessage(t, ctx, ticket, given)
  const mailbox = await mailboxOf(t, ticket)
  if (!mailbox) return addMessage(t, ctx, ticket, { ...given, delivery: 'failed', delivery_error: NO_MAILBOX })
  const messageId = `<${ctx.newId().toLowerCase()}.${ticket.id.toLowerCase()}@${mailbox.address.split('@')[1]}>`
  const row = await addMessage(t, ctx, ticket, { ...given, delivery: 'queued', email_message_id: messageId })
  await ctx.jobs.enqueue(SendMessageJob, { messageId: row.id }, { uniqueKey: `message:${row.id}` })
  return row
}

/**
 * Çözüm bildirimi ve memnuniyet anketi (ayar), tek iletide. Yanıtla birlikte çözülen bilette bildirim ayrıca
 * gönderilmez; puan verilmiş bilette anket yinelenmez.
 */
export async function noticeResolved(d: { readonly t: HelpdeskTables }, ctx: HandlerContext, ticket: TicketRow, answered = false): Promise<void> {
  const settings = await loadSettings(d.t.settings)
  const notice = settings.notifyResolved && !answered
  const survey = settings.sendSurvey && ticket.csat_score === null
  if ((!notice && !survey) || !ticket.requester_email || !(await mailboxOf(d.t, ticket))) return
  const again = settings.reopenDays > 0 ? sourceText(' Sorununuz sürüyorsa {reopenDays} gün içinde bu e-postayı yanıtlayın; talebiniz yeniden açılır.', { reopenDays: settings.reopenDays }) : ''
  const parts = [...(notice ? [sourceText('{number} numaralı talebiniz çözüldü olarak işaretlendi.{again}', { number: ticket.number, again })] : []), ...(survey ? [surveyText(ticket.number)] : [])]
  await sendToCustomer(d.t, ctx, ticket, { author_type: 'system', body: parts.join('\n\n') })
  if (survey) await d.t.tickets.update({ id: ticket.id }, { survey_sent_at: ctx.now().toISOString() })
}
