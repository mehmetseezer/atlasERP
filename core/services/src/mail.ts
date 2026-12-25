import type { Logger } from '@atlas/core-kernel'
import { InfrastructureError } from '@atlas/kernel'
import type { MailAccess, MailboxAccount, MailboxBatch, MailboxCursor, OutgoingMail } from '@atlas/sdk'

/**
 * E-posta kanalı (PDF 3.6 "i18n / Notifications: mail adapter'ı"). Core yalnızca portu ve
 * bağımlılıksız iki taşıyıcıyı tanımlar; SMTP taşıyıcısı composition root'tadır (apps/server).
 * Gönderim her zaman kuyruktan yapılır: dış I/O transaction kapsamının dışında kalır (PDF 3.7).
 */
export interface MailMessage extends OutgoingMail {
  readonly html?: string
}

export interface MailTransport {
  /** Sağlık ve log için kısa ad: `log`, `memory`, `smtp`. */
  readonly name: string
  send(message: MailMessage): Promise<void>
}

/** Posta kutusu okuyucusu; IMAP uygulaması composition root'tadır (apps/server/start/mailbox.ts). */
export interface MailboxReader {
  read(account: MailboxAccount, cursor?: MailboxCursor): Promise<MailboxBatch>
}

/** Modüllerin arka plan işlerine verilen e-posta yüzeyi; `allowed` manifest'teki "mail" kabiliyetini sorar. */
export class MailGateway {
  readonly #o: { transport?: MailTransport; reader?: MailboxReader; allowed: (owner: string) => boolean }

  constructor(options: { transport?: MailTransport; reader?: MailboxReader; allowed: (owner: string) => boolean }) {
    this.#o = options
  }

  accessFor(owner: string): MailAccess {
    const { transport, reader, allowed } = this.#o
    const check = () => {
      if (!allowed(owner)) throw new InfrastructureError(`${owner}: e-posta için manifest'te "mail" kabiliyeti bildirilmeli.`)
    }
    return {
      canSend: transport !== undefined,
      async send(message) {
        check()
        if (!transport) throw new InfrastructureError('E-posta gönderimi kapalı (ATLAS_MAIL_TRANSPORT).')
        await transport.send(message)
      },
      async receive(account, cursor) {
        check()
        if (!reader) throw new InfrastructureError('Posta kutusu okuyucusu yapılandırılmamış.')
        return reader.read(account, cursor)
      },
    }
  }
}

/** Geliştirme taşıyıcısı: e-postayı göndermez, yapılandırılmış log satırı yazar (gövde loglanmaz). */
export class LogMailTransport implements MailTransport {
  readonly name = 'log'
  readonly #logger: Logger

  constructor(logger: Logger) {
    this.#logger = logger
  }

  send(message: MailMessage): Promise<void> {
    this.#logger.info('e-posta (log taşıyıcısı, gönderilmedi)', {
      to: maskAddress(message.to),
      subject: message.subject,
    })
    return Promise.resolve()
  }
}

/** Test taşıyıcısı: gönderilenleri bellekte tutar. */
export class MemoryMailTransport implements MailTransport {
  readonly name = 'memory'
  readonly sent: MailMessage[] = []

  send(message: MailMessage): Promise<void> {
    this.sent.push(message)
    return Promise.resolve()
  }
}

/** Logda adresin yalnızca ilk harfi ve alan adı görünür (PDF 8.9: kişisel veri maskelenir). */
export function maskAddress(address: string): string {
  const at = address.lastIndexOf('@')
  if (at < 1) return '***'
  return `${address[0]}***${address.slice(at)}`
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c)
}
