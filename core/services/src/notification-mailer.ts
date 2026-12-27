import { __, translateStored } from '@atlas/kernel'
import type { Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import { defineJob, type JobDefinition } from '@atlas/sdk'
import type { JobQueue } from './jobs.ts'
import type { NotificationEmailChannel } from './notifications.ts'
import { escapeHtml, maskAddress, type MailTransport } from './mail.ts'

export interface MailRecipient {
  readonly email: string
  readonly name: string
  readonly isActive: boolean
}

export interface NotificationMailerOptions {
  readonly tx: TransactionManager
  readonly queue: JobQueue
  readonly transport: MailTransport
  readonly logger: Logger
  /** Kimlik kaynağı (base): alıcının adresi ve etkinliği. */
  readonly recipient: (userId: string) => Promise<MailRecipient | undefined>
  /** İletiyi alıcının dilinde kurar; verilmezse varsayılan dil geçerlidir. */
  readonly inLocaleOf?: <T>(userId: string, run: () => T) => Promise<T>
  /** Bağlantıları mutlak yapmak için uygulama kökü (APP_URL). */
  readonly appUrl: string
  /** Konu öneki; varsayılan "Atlas". */
  readonly productName?: string
}

export const NotificationEmailJob = defineJob<{ notificationId: string }>('core.notification-email')

interface Row {
  user_id: string
  title: string
  body: string | null
  link: string | null
  read_at: string | null
}

/**
 * Bildirimlerin e-posta kanalı. Her bildirim için bir kuyruk işi açar; iş, gönderim anında
 * bildirimi yeniden okur: kullanıcı bu arada uygulamada okuduysa veya pasife alındıysa e-posta
 * gitmez. Taşıyıcı hatası kuyruğun yeniden deneme / dead-letter akışına düşer.
 */
export class NotificationMailer implements NotificationEmailChannel {
  readonly #o: NotificationMailerOptions

  constructor(options: NotificationMailerOptions) {
    this.#o = options
    options.queue.register('core', {
      job: NotificationEmailJob as JobDefinition<unknown>,
      maxAttempts: 6,
      timeoutMs: 60_000,
      validate: (payload) => {
        const id = (payload as { notificationId?: unknown } | null)?.notificationId
        if (typeof id !== 'string' || id.length === 0 || id.length > 64) throw new Error('notificationId eksik')
        return { notificationId: id }
      },
      handle: async (payload, ctx) => {
        await this.send((payload as { notificationId: string }).notificationId, ctx.companyId)
      },
    })
  }

  get transport(): string {
    return this.#o.transport.name
  }

  async enqueue(notificationIds: readonly string[]): Promise<void> {
    for (const notificationId of notificationIds) {
      await this.#o.queue.enqueue(
        NotificationEmailJob,
        { notificationId },
        { uniqueKey: `notification-email:${notificationId}` }
      )
    }
  }

  /** Kuyruk işinin gövdesi; testler doğrudan da çağırabilir. */
  async send(notificationId: string, companyId: string | undefined): Promise<'sent' | 'skipped'> {
    if (!companyId) return 'skipped'
    const row = await this.#o.tx
      .connectionForRead()
      .get<Row>('SELECT user_id, title, body, link, read_at FROM core_notifications WHERE id = ? AND company_id = ?', [
        notificationId,
        companyId,
      ])
    if (!row || row.read_at) return 'skipped'
    const to = await this.#o.recipient(row.user_id)
    if (!to || !to.isActive || !to.email) return 'skipped'
    const product = this.#o.productName ?? 'Atlas'
    const url = row.link ? new URL(row.link, this.#o.appUrl).toString() : undefined
    const compose = () => {
      const title = translateStored(row.title)
      const body = row.body ? translateStored(row.body) : ''
      const text = [
        __('Merhaba {name},', { name: to.name }),
        '',
        title,
        ...(body ? ['', body] : []),
        ...(url ? ['', url] : []),
      ].join('\n')
      const html = [
        `<p>${__('Merhaba {name},', { name: escapeHtml(to.name) })}</p>`,
        `<p><strong>${escapeHtml(title)}</strong></p>`,
        ...(body ? [`<p>${escapeHtml(body).replace(/\n/g, '<br>')}</p>`] : []),
        ...(url ? [`<p><a href="${escapeHtml(url)}">${__('Kaydı aç')}</a></p>`] : []),
        `<p style="color:#666;font-size:12px">${__('Bu e-postayı bildirim tercihlerinizden kapatabilirsiniz.')}</p>`,
      ].join('\n')
      return { subject: `[${product}] ${title}`, text, html }
    }
    const message = await (this.#o.inLocaleOf?.(row.user_id, compose) ?? compose())
    await this.#o.transport.send({ to: to.email, ...message })
    this.#o.logger.info('bildirim e-postası gönderildi', {
      notificationId,
      to: maskAddress(to.email),
      transport: this.#o.transport.name,
    })
    return 'sent'
  }
}
