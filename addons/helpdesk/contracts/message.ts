/** Yazışma, gelen e-posta, SLA durumu ve posta kutusu sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { TicketDto, TicketStatus } from './ticket.ts'

export type MessageAuthor = 'customer' | 'agent' | 'system'
/** none: e-posta gerekmiyor · queued: kuyrukta · sent: gönderildi · failed: gönderilemedi */
export type MessageDelivery = 'none' | 'queued' | 'sent' | 'failed'

export interface TicketMessageDto {
  readonly id: string
  readonly ticketId: string
  readonly authorType: MessageAuthor
  readonly authorName: string
  readonly authorEmail: string
  readonly body: string
  /** İç not: müşteriye gitmez */
  readonly isInternal: boolean
  /** Ek dosyaların adları; dosyalar posta kutusunda kalır */
  readonly attachments: readonly string[]
  readonly delivery: MessageDelivery
  readonly deliveryError: string
  readonly createdAt: string
}
/** İzin: helpdesk.ticket.read. Eskiden yeniye. */
export const ListTicketMessages = defineQuery<{ readonly ticketId: string }, TicketMessageDto[]>('helpdesk.list-ticket-messages.v1')

/** Yanıtla birlikte geçilebilen durumlar */
export type ReplyStatus = Extract<TicketStatus, 'pending_customer' | 'resolved'>
export interface ReplyTicketInput {
  readonly id: string
  readonly body: string
  /** true: iç not; müşteriye gitmez ve ilk yanıt sayılmaz */
  readonly internal?: boolean
  /** Yanıttan sonra geçilecek durum; o düğmenin izni de gerekir */
  readonly status?: ReplyStatus
  /** Yanıta metni eklenen bilgi bankası makalesi; kullanım sayısı artar */
  readonly articleId?: string
}
/** İzin: helpdesk.ticket.reply. Talep edenin e-postası varsa yanıt e-postayla da gider. */
export const ReplyTicket = defineCommand<ReplyTicketInput, TicketMessageDto>('helpdesk.reply-ticket.v1')
/** İzin: helpdesk.ticket.reply. Gönderilemeyen yanıtı yeniden kuyruğa alır. */
export const ResendMessage = defineCommand<{ readonly messageId: string }, TicketMessageDto>('helpdesk.resend-message.v1')

export interface ReceiveEmailInput {
  readonly mailboxId: string
  /** Köşeli ayraçlarıyla; aynı ileti ikinci kez işlenmez */
  readonly messageId: string
  readonly inReplyTo?: string
  readonly references?: readonly string[]
  readonly fromAddress: string
  readonly fromName?: string
  readonly subject: string
  readonly text: string
  readonly attachments?: readonly string[]
  /** Otomatik yanıt ya da teslim bildirimi: bilet açmaz, durumu değiştirmez */
  readonly automatic?: boolean
}
export interface ReceiveEmailResult {
  /** created: yeni bilet · added: var olan bilete yazıldı · ignored: işlenmedi (tekrar, otomatik ya da kendi adresimiz) */
  readonly outcome: 'created' | 'added' | 'ignored'
  readonly ticketId: string | null
}
/** İzin: helpdesk.mailbox.update. Posta kutusunu okuyan iş çağırır. */
export const ReceiveEmail = defineCommand<ReceiveEmailInput, ReceiveEmailResult>('helpdesk.receive-email.v1')

export interface TicketSlaDto {
  readonly ticketId: string
  /** Uyan politika yoksa '' */
  readonly policyName: string
  readonly firstResponseDue: string | null
  readonly firstRespondedAt: string | null
  readonly firstResponseBreached: boolean
  readonly resolutionDue: string | null
  readonly resolvedAt: string | null
  readonly resolutionBreached: boolean
  /** Müşteri beklenirken ya da çözülünce saat durur */
  readonly paused: boolean
}
/** İzin: helpdesk.ticket.read. Görülebilen biletlerin SLA durumu. */
export const ListTicketSlas = defineQuery<{ readonly ticketId?: string; readonly ticketIds?: readonly string[] }, TicketSlaDto[]>('helpdesk.list-ticket-slas.v1')

/** İzin: helpdesk.ticket.read. Carinin biletleri, en yeni önce. */
export const ListTicketsByPartner = defineQuery<{ readonly partnerId: string; readonly openOnly?: boolean }, TicketDto[]>('helpdesk.list-tickets-by-partner.v1')

/** İzin: helpdesk.ticket.read. Kullanıcının üyesi ya da lideri olduğu ekipler. */
export const ListMyTeams = defineQuery<Record<string, never>, readonly string[]>('helpdesk.list-my-teams.v1')

/** İzin: helpdesk.ticket.update. Uyarı, aşım ve kendiliğinden kapanma; zamanlanmış iş beş dakikada bir çalıştırır. */
export const RunSweep = defineCommand<Record<string, never>, { readonly alerted: number; readonly closed: number }>('helpdesk.run-sweep.v1')

export interface MailboxStatusDto {
  readonly mailboxId: string
  readonly hasPassword: boolean
  readonly checkedAt: string | null
  /** Son okumadaki hata; başarılıysa '' */
  readonly lastError: string
}
/** İzin: helpdesk.mailbox.read */
export const ListMailboxStatuses = defineQuery<Record<string, never>, MailboxStatusDto[]>('helpdesk.list-mailbox-statuses.v1')
/** İzin: helpdesk.mailbox.update. Parola şifreli saklanır ve geri okunmaz. */
export const SetMailboxPassword = defineCommand<{ readonly id: string; readonly password: string }, void>('helpdesk.set-mailbox-password.v1')
/** İzin: helpdesk.mailbox.update. Posta kutularını şimdi okur (arka planda). */
export const CheckMailboxes = defineCommand<Record<string, never>, void>('helpdesk.check-mailboxes.v1')
