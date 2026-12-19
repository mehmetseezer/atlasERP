import type { Logger } from '@atlas/core-kernel'

/**
 * E-posta kanalı (PDF 3.6 "i18n / Notifications: mail adapter'ı"). Core yalnızca portu ve
 * bağımlılıksız iki taşıyıcıyı tanımlar; SMTP taşıyıcısı composition root'tadır (apps/server).
 * Gönderim her zaman kuyruktan yapılır: dış I/O transaction kapsamının dışında kalır (PDF 3.7).
 */
export interface MailMessage {
  readonly to: string
  readonly subject: string
  readonly text: string
  readonly html?: string
}

export interface MailTransport {
  /** Sağlık ve log için kısa ad: `log`, `memory`, `smtp`. */
  readonly name: string
  send(message: MailMessage): Promise<void>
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
