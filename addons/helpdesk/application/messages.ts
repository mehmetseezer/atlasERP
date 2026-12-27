/** Bilet yazışması: yanıt, iç not, gelen e-posta ve gönderim durumu (Modül Kitapçığı helpdesk, kural 2, 5 ve 6). */
import { AuthorizationError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineQuery, ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type OutgoingMail, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ListMyTeams,
  ListTicketMessages,
  ListTicketsByPartner,
  ReceiveEmail,
  ReplyTicket,
  ResendMessage,
  type MessageAuthor,
  type MessageDelivery,
  type ReceiveEmailInput,
  type ReceiveEmailResult,
  type ReplyStatus,
  type ReplyTicketInput,
  type TicketDto,
  type TicketMessageDto,
} from '../contracts/index.ts'
import { bareSubject, isReply, numbersIn, replySubject } from '../domain/mail.ts'
import { surveyAnswer } from '../domain/survey.ts'
import { teamsOf, visibleTicket } from './access.ts'
import { markFirstResponse } from './clock.ts'
import { changeTicket, openTicket, type HelpdeskDeps } from './flow.ts'
import { addMessage, mailboxOf, NO_MAILBOX, SendMessageJob, sendToCustomer } from './outbox.ts'
import type { ContactMatch, MessageRow, TicketRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { keepAnswer, survivor } from './ticket-work.ts'
import { toTicket } from './ticket-row.ts'

export { fillTemplate } from '../domain/mail.ts'

const READ = { permission: 'helpdesk.ticket.read' } as const
const REPLY = { permission: 'helpdesk.ticket.reply' } as const
const MAILBOX = { permission: 'helpdesk.mailbox.update' } as const
const RESOURCE = 'helpdesk.ticket'
const DAY = 86_400_000
const BODY_MAX = 100_000
const FINISHED = ['closed', 'cancelled']

const toMessage = (r: MessageRow): TicketMessageDto => ({
  id: r.id,
  ticketId: r.ticket_id,
  authorType: r.author_type as MessageAuthor,
  authorName: r.author_name,
  authorEmail: r.author_email,
  body: r.body,
  isInternal: r.is_internal === 1,
  attachments: r.attachments ? r.attachments.split('\n') : [],
  delivery: r.delivery as MessageDelivery,
  deliveryError: r.delivery_error,
  createdAt: r.created_at,
})

const oneId = <K extends string>(key: K) => (input: unknown): Record<K, string> => {
  const r = new InputReader(input)
  const value = r.text(key, { required: true, pattern: ID }) ?? ''
  r.done()
  return { [key]: value } as Record<K, string>
}

/** İzin: helpdesk.mailbox.update. Kuyruktaki iletinin e-postası; gönderilmişse null. */
export const GetOutgoingEmail = defineQuery<{ readonly messageId: string }, OutgoingMail | null>('helpdesk.get-outgoing-email.v1')
/** İzin: helpdesk.mailbox.update */
export const RecordDelivery = defineCommand<{ readonly messageId: string; readonly error?: string }, void>('helpdesk.record-delivery.v1')

export function messageQueryHandlers({ t }: HelpdeskDeps) {
  const list: QueryHandlerRegistration<{ ticketId: string }, TicketMessageDto[]> = {
    query: ListTicketMessages,
    access: READ,
    validate: oneId('ticketId'),
    async handle({ ticketId }, ctx) {
      const ticket = await t.tickets.findOne({ id: ticketId })
      if (!ticket || !(await visibleTicket(ctx, t))(ticket)) throw new NotFoundError(__('Bilet bulunamadı.'))
      return (await t.messages.find({ ticket_id: ticketId }, { orderBy: [['created_at', 'asc'], ['id', 'asc']] })).map(toMessage)
    },
  }
  const byPartner: QueryHandlerRegistration<{ partnerId: string; openOnly?: boolean }, TicketDto[]> = {
    query: ListTicketsByPartner,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const openOnly = r.bool('openOnly') ?? false
      r.done()
      return { partnerId, openOnly }
    },
    async handle({ partnerId, openOnly }, ctx) {
      const rows = (await t.tickets.find({ partner_id: partnerId }, { orderBy: [['created_at', 'desc']] })).filter(await visibleTicket(ctx, t))
      return rows.filter((x) => !openOnly || !['resolved', ...FINISHED].includes(x.status)).map(toTicket)
    },
  }
  const myTeams: QueryHandlerRegistration<Record<string, never>, readonly string[]> = {
    query: ListMyTeams,
    access: READ,
    handle: async (_input, ctx) => (ctx.principal?.userId ? [...(await teamsOf(t, ctx.principal.userId))] : []),
  }
  const outgoing: QueryHandlerRegistration<{ messageId: string }, OutgoingMail | null> = {
    query: GetOutgoingEmail,
    access: MAILBOX,
    validate: oneId('messageId'),
    async handle({ messageId }) {
      const row = await t.messages.findOne({ id: messageId })
      const ticket = row && (await t.tickets.findOne({ id: row.ticket_id }))
      if (!row || !ticket || row.delivery !== 'queued' || !ticket.requester_email) return null
      const mailbox = await mailboxOf(t, ticket)
      if (!mailbox) return null
      const thread = (await t.messages.find({ ticket_id: ticket.id }, { orderBy: [['created_at', 'asc'], ['id', 'asc']] })).filter((m) => m.email_message_id && m.id !== row.id && m.created_at <= row.created_at)
      const last = thread.filter((m) => m.author_type === 'customer').at(-1)?.email_message_id
      return {
        to: ticket.requester_email,
        subject: replySubject(ticket.subject, ticket.number),
        text: mailbox.signature ? `${row.body}\n\n${mailbox.signature}` : row.body,
        replyTo: mailbox.address,
        ...(mailbox.display_name ? { fromName: mailbox.display_name } : {}),
        ...(row.email_message_id ? { messageId: row.email_message_id } : {}),
        ...(last ? { inReplyTo: last } : {}),
        references: thread.slice(-10).map((m) => m.email_message_id!),
        automatic: row.author_type === 'system',
      }
    },
  }
  return [list, byPartner, myTeams, outgoing]
}

/** Yanıtın ait olduğu bilet: önce ileti zinciri, sonra başlıktaki numara, en son aynı kişinin aynı başlığı (kabul 4). */
async function findTicket({ t }: HelpdeskDeps, input: ReceiveEmailInput, contact: ContactMatch | null): Promise<TicketRow | undefined> {
  for (const id of [input.inReplyTo, ...[...(input.references ?? [])].reverse()]) {
    const message = id ? await t.messages.findOne({ email_message_id: id }) : undefined
    if (message) return t.tickets.findOne({ id: message.ticket_id })
  }
  // Numara ve başlık tahmin edilebilir: yalnızca talebi açan kişi ya da aynı cariden yazan kabul edilir.
  const related = (x: TicketRow) => x.requester_email === input.fromAddress || (!!contact && x.partner_id === contact.partnerId)
  for (const number of numbersIn(input.subject)) {
    const ticket = await t.tickets.findOne({ number })
    if (ticket && related(ticket)) return survivor(t, ticket)
  }
  if (!isReply(input.subject)) return undefined
  const subject = bareSubject(input.subject)
  const mine = await t.tickets.find({ requester_email: input.fromAddress }, { orderBy: [['created_at', 'desc']] })
  return subject ? mine.find((x) => !FINISHED.includes(x.status) && bareSubject(x.subject) === subject) : undefined
}

export function messageCommandHandlers(d: HelpdeskDeps) {
  const { t, s } = d
  async function locked(ctx: HandlerContext, id: string): Promise<TicketRow> {
    const ticket = await t.tickets.lockForUpdate({ id })
    if (!ticket || !(await visibleTicket(ctx, t))(ticket)) throw new NotFoundError(__('Bilet bulunamadı.'))
    return ticket
  }

  const reply: CommandHandlerRegistration<ReplyTicketInput, TicketMessageDto> = {
    command: ReplyTicket,
    access: REPLY,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const body = r.text('body', { required: true, max: 20_000 }) ?? ''
      const internal = r.bool('internal') ?? false
      const status = r.text('status', { pattern: /^(pending_customer|resolved)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
      const articleId = r.text('articleId', { pattern: ID }) || undefined
      r.done()
      return { id, body, internal, ...(articleId ? { articleId } : {}), ...(status ? { status: status as ReplyStatus } : {}) }
    },
    async handle(input, ctx) {
      const ticket = await locked(ctx, input.id)
      const me = ctx.principal?.kind === 'system' ? null : (ctx.principal?.userId ?? null)
      const author = { author_type: 'agent', author_id: me, author_name: me ? ((await s.colleagues()).get(me) ?? '') : '', body: input.body }
      ctx.audit.resource(RESOURCE, ticket.id)
      if (input.internal) return toMessage(await addMessage(t, ctx, ticket, { ...author, is_internal: 1 }))
      if (FINISHED.includes(ticket.status)) throw new ValidationError(__('Kapalı bilete yanıt yazılmaz; iç not ekleyebilir ya da yeni bilet açabilirsiniz.'), [])
      const step = input.status === 'resolved' ? 'resolve' : 'wait'
      if (input.status && input.status !== ticket.status && !(await ctx.can(`helpdesk.ticket.${step}`))) throw new AuthorizationError(__('Yanıtla birlikte bu duruma geçme yetkiniz yok.'))
      if (ticket.status === 'resolved' && input.status === 'pending_customer') throw new ValidationError(__('Çözülmüş bileti önce yeniden açın.'), [])
      const message = await sendToCustomer(t, ctx, ticket, author)
      await markFirstResponse(t, ctx, ticket)
      const article = input.articleId ? await t.articles.lockForUpdate({ id: input.articleId }) : undefined
      if (article) await t.articles.update({ id: article.id }, { helpful_count: article.helpful_count + 1 })
      const claim = !ticket.assignee_id && me ? { assignee_id: me } : {}
      const status = input.status ?? (ticket.status === 'new' ? 'open' : ticket.status)
      if (status !== ticket.status || claim.assignee_id) await changeTicket(d, ctx, ticket, { status, ...claim }, 'reply', { answered: true })
      return toMessage(message)
    },
  }

  const resend: CommandHandlerRegistration<{ messageId: string }, TicketMessageDto> = {
    command: ResendMessage,
    access: REPLY,
    validate: oneId('messageId'),
    async handle({ messageId }, ctx) {
      const row = await t.messages.lockForUpdate({ id: messageId })
      if (!row) throw new NotFoundError(__('İleti bulunamadı.'))
      const ticket = await locked(ctx, row.ticket_id)
      if (row.delivery !== 'failed') throw new ValidationError(__('Yalnızca gönderilemeyen yanıt yeniden gönderilir.'), [])
      const mailbox = await mailboxOf(t, ticket)
      if (!mailbox) throw new ValidationError(__(NO_MAILBOX), [])
      const patch = { delivery: 'queued', delivery_error: '', email_message_id: row.email_message_id ?? `<${ctx.newId().toLowerCase()}@${mailbox.address.split('@')[1]}>` }
      await t.messages.update({ id: row.id }, patch)
      await ctx.jobs.enqueue(SendMessageJob, { messageId: row.id }, { uniqueKey: `message:${row.id}` })
      ctx.audit.resource(RESOURCE, ticket.id)
      return toMessage({ ...row, ...patch })
    },
  }

  const delivery: CommandHandlerRegistration<{ messageId: string; error?: string }, void> = {
    command: RecordDelivery,
    access: MAILBOX,
    validate(input) {
      const r = new InputReader(input)
      const messageId = r.text('messageId', { required: true, pattern: ID }) ?? ''
      const error = r.text('error', { max: 500 })
      r.done()
      return { messageId, ...(error ? { error } : {}) }
    },
    async handle({ messageId, error }, ctx) {
      const row = await t.messages.lockForUpdate({ id: messageId })
      if (!row || row.delivery !== 'queued') return
      await t.messages.update({ id: row.id }, { delivery: error ? 'failed' : 'sent', delivery_error: error ?? '' })
      const ticket = error ? await t.tickets.findOne({ id: row.ticket_id }) : undefined
      const user = row.author_id ?? ticket?.assignee_id
      if (ticket && user)
        await ctx.notifications.notify([user], {
          kind: 'helpdesk.reply-failed',
          title: sourceText('Yanıt e-postası gönderilemedi'),
          body: `${ticket.number} · ${ticket.subject}`,
          link: `/helpdesk/tickets/${ticket.id}`,
          resource: { type: RESOURCE, id: ticket.id },
          includeActor: true,
        })
    },
  }

  const receive: CommandHandlerRegistration<ReceiveEmailInput, ReceiveEmailResult> = {
    command: ReceiveEmail,
    access: MAILBOX,
    validate(input) {
      const r = new InputReader(input)
      const text = (key: string, max: number, required = false) => r.text(key, { max, required }) ?? ''
      const strings = (key: string) => {
        const value = (input as Record<string, unknown> | null)?.[key]
        return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []
      }
      const out = {
        mailboxId: r.text('mailboxId', { required: true, pattern: ID }) ?? '',
        messageId: text('messageId', 1000, true),
        inReplyTo: text('inReplyTo', 1000),
        references: strings('references').slice(-50),
        fromAddress: text('fromAddress', 320).toLowerCase(),
        fromName: text('fromName', 500).slice(0, 200),
        subject: text('subject', 2000).slice(0, 200) || '(konu yok)',
        text: text('text', BODY_MAX),
        attachments: strings('attachments').slice(0, 50),
        automatic: r.bool('automatic') ?? false,
      }
      r.done()
      return out
    },
    async handle(input, ctx) {
      const mailbox = await t.mailboxes.findOne({ id: input.mailboxId })
      if (!mailbox) throw new NotFoundError(__('E-posta adresi bulunamadı.'))
      const ignored: ReceiveEmailResult = { outcome: 'ignored', ticketId: null }
      if (await t.messages.findOne({ email_message_id: input.messageId })) return ignored
      // Kendi adresimizden gelen ileti bilet açarsa iki kutu birbirine yanıt verebilir.
      if ((await t.mailboxes.find({})).some((m) => m.address === input.fromAddress)) return ignored

      const contact = input.fromAddress ? await s.contactByEmail(input.fromAddress) : null
      const found = await findTicket(d, input, contact)
      const message = {
        author_type: 'customer',
        author_name: input.fromName || contact?.personName || '',
        author_email: input.fromAddress,
        body: input.text || sourceText('(boş ileti)'),
        attachments: (input.attachments ?? []).map((a) => a.replace(/\s+/g, ' ')).join('\n'),
        email_message_id: input.messageId,
      }
      if (input.automatic) {
        if (!found) return ignored
        await addMessage(t, ctx, found, { ...message, author_type: 'system', is_internal: 1 })
        return { outcome: 'added', ticketId: found.id }
      }

      const ticket = found && (await t.tickets.lockForUpdate({ id: found.id }))
      // Anket yanıtı bileti yeniden açmaz; yalnızca talebi açan kişinin puanı sayılır.
      const answer = ticket?.survey_sent_at && ticket.csat_score === null && ['resolved', 'closed'].includes(ticket.status) && ticket.requester_email === input.fromAddress ? surveyAnswer(input.text) : null
      if (ticket && answer) {
        await addMessage(t, ctx, ticket, message)
        await keepAnswer(t, ctx, ticket, answer)
        return { outcome: 'added', ticketId: ticket.id }
      }
      if (ticket && (await accepts(ctx, ticket))) {
        await addMessage(t, ctx, ticket, message)
        const after = ['pending_customer', 'resolved'].includes(ticket.status) ? await changeTicket(d, ctx, ticket, { status: ticket.assignee_id ? 'open' : 'new' }, 'email') : ticket
        const lead = after.team_id ? (await t.teams.findOne({ id: after.team_id }))?.lead_user_id : null
        const user = after.assignee_id ?? lead
        if (user)
          await ctx.notifications.notify([user], {
            kind: 'helpdesk.customer-replied',
            title: sourceText('Müşteri yanıtladı'),
            body: `${after.number} · ${after.subject}`,
            link: `/helpdesk/tickets/${after.id}`,
            resource: { type: RESOURCE, id: after.id },
          })
        ctx.audit.resource(RESOURCE, after.id)
        return { outcome: 'added', ticketId: after.id }
      }

      const opened = await openTicket(
        d,
        ctx,
        {
          subject: input.subject,
          description: '',
          channel: 'email',
          partner_id: contact?.partnerId ?? ticket?.partner_id ?? null,
          requester_name: message.author_name,
          requester_email: input.fromAddress,
          category_id: ticket?.category_id ?? null,
          priority: null,
          team_id: mailbox.team_id ?? ticket?.team_id ?? null,
          assignee_id: null,
          tags: '',
          related_ticket_id: ticket?.id ?? null,
        },
        mailbox.id
      )
      await addMessage(t, ctx, opened, message)
      return { outcome: 'created', ticketId: opened.id }
    },
  }

  /** Kapalı bilete ve yeniden açma süresi geçmiş çözüme yazılan ileti yeni bilet açar (kural 6). */
  async function accepts(ctx: HandlerContext, ticket: TicketRow): Promise<boolean> {
    if (FINISHED.includes(ticket.status)) return false
    if (ticket.status !== 'resolved') return true
    const clock = await t.clocks.findOne({ ticket_id: ticket.id })
    const { reopenDays } = await loadSettings(t.settings)
    return !!clock?.resolved_at && ctx.now().getTime() - Date.parse(clock.resolved_at) <= reopenDays * DAY
  }

  return [reply, resend, delivery, receive]
}
