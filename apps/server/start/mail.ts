/**
 * Posta taşıyıcısı fabrikası (L5 composition root). Core yalnızca MailTransport portunu bilir;
 * SMTP bağımlılığı (nodemailer) burada kalır.
 */
import nodemailer from 'nodemailer'
import type { Logger } from '@atlas/core-kernel'
import { LogMailTransport, type MailMessage, type MailTransport } from '@atlas/core-services'

export interface MailConfig {
  readonly mailTransport: 'none' | 'log' | 'smtp'
  readonly mailFrom?: string | undefined
  readonly smtpHost?: string | undefined
  readonly smtpPort: number
  readonly smtpSecure: boolean
  readonly smtpUser?: string | undefined
  readonly smtpPassword?: string | undefined
}

/** "Atlas ERP <erp@ornek.com>" → "erp@ornek.com" */
const addressOf = (from: string) => /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from

export class SmtpMailTransport implements MailTransport {
  readonly name = 'smtp'
  readonly #from: string
  readonly #transporter: ReturnType<typeof nodemailer.createTransport>

  constructor(config: MailConfig) {
    if (!config.smtpHost) throw new Error('ATLAS_MAIL_TRANSPORT=smtp için SMTP_HOST gerekli.')
    if (!config.mailFrom) throw new Error('ATLAS_MAIL_TRANSPORT=smtp için ATLAS_MAIL_FROM gerekli.')
    this.#from = config.mailFrom
    this.#transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      // 587'de şifresiz devam edilmez (PDF 8.9: aktarımda şifreleme)
      requireTLS: !config.smtpSecure,
      ...(config.smtpUser ? { auth: { user: config.smtpUser, pass: config.smtpPassword ?? '' } } : {}),
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    })
  }

  async send(message: MailMessage): Promise<void> {
    await this.#transporter.sendMail({
      from: message.fromName ? { name: message.fromName, address: addressOf(this.#from) } : this.#from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.attachments?.length
        ? { attachments: message.attachments.map((a) => ({ filename: a.name, contentType: a.mime, content: Buffer.from(a.data) })) }
        : {}),
      ...(message.html ? { html: message.html } : {}),
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      ...(message.messageId ? { messageId: message.messageId } : {}),
      ...(message.inReplyTo ? { inReplyTo: message.inReplyTo } : {}),
      ...(message.references?.length ? { references: [...message.references] } : {}),
      ...(message.automatic ? { headers: { 'Auto-Submitted': 'auto-generated' } } : {}),
    })
  }
}

export function createMailTransport(config: MailConfig, logger: Logger): MailTransport | undefined {
  switch (config.mailTransport) {
    case 'smtp':
      return new SmtpMailTransport(config)
    case 'log':
      return new LogMailTransport(logger)
    default:
      return undefined
  }
}
