/**
 * IMAP posta kutusu okuyucusu (L5 composition root). Core yalnızca MailboxReader portunu bilir; imapflow ve
 * mailparser bağımlılığı burada kalır. Kutu salt okunur açılır: iletiler okundu işaretlenmez, silinmez.
 */
import { ImapFlow } from 'imapflow'
import { simpleParser, type ParsedMail } from 'mailparser'
import type { IncomingMail, MailboxAccount, MailboxBatch, MailboxCursor } from '@atlas/sdk'
import type { MailboxReader } from '@atlas/core-services'

/** Bir turda okunan ileti; kalanı sonraki turda gelir. */
const BATCH = 50
/** İletinin okunan en çok baytı: gövde baştadır, büyük eklerin tamamı indirilmez. */
const MAX_BYTES = 1024 * 1024

const TAG = /<[^<>\s]+>/g
const tags = (value: string | readonly string[] | undefined): string[] =>
  value === undefined ? [] : (typeof value === 'string' ? [value] : value).flatMap((v) => v.match(TAG) ?? [])

/**
 * mailparser, ekli iletinin yalnız HTML olan gövdesini metne çevirmez (multipart/mixed). Gövde tek başına bir
 * ileti gibi yeniden ayrıştırılınca aynı dönüşümden geçer.
 */
async function textOf(mail: ParsedMail): Promise<string> {
  if (mail.text?.trim() || !mail.html) return mail.text ?? ''
  return (await simpleParser(`Content-Type: text/html; charset=utf-8\r\n\r\n${mail.html}`, { skipImageLinks: true })).text ?? ''
}

/** Ham iletiyi (RFC 822) sadeleştirir. */
export async function parseIncoming(uid: number, source: Buffer): Promise<IncomingMail> {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true })
  const header = (name: string) => {
    const value = mail.headers.get(name)
    return typeof value === 'string' ? value.trim().toLowerCase() : ''
  }
  const from = mail.from?.value[0]
  const fromAddress = (from?.address ?? '').trim().toLowerCase()
  const submitted = header('auto-submitted')
  return {
    uid,
    messageId: tags(mail.messageId)[0] ?? '',
    inReplyTo: tags(mail.inReplyTo)[0] ?? '',
    references: tags(mail.references),
    fromAddress,
    fromName: (from?.name ?? '').trim(),
    subject: (mail.subject ?? '').replace(/\s+/g, ' ').trim(),
    text: (await textOf(mail)).replace(/\r\n/g, '\n').trim(),
    attachments: mail.attachments.map((a) => a.filename ?? 'adsız dosya'),
    automatic:
      !fromAddress ||
      /^(mailer-daemon|postmaster)@/.test(fromAddress) ||
      (submitted !== '' && submitted !== 'no') ||
      // "list" ve List-ID sayılmaz: destek adresi bir posta grubuysa her iletide bulunur
      /^(bulk|junk|auto_reply)$/.test(header('precedence')) ||
      mail.headers.has('x-autoreply'),
  }
}

export class ImapMailboxReader implements MailboxReader {
  readonly #insecure: boolean

  /** `insecure` yalnızca testler içindir: TLS'siz bağlanır. */
  constructor(options: { readonly insecure?: boolean } = {}) {
    this.#insecure = options.insecure ?? false
  }

  async read(account: MailboxAccount, cursor?: MailboxCursor): Promise<MailboxBatch> {
    const secure = !this.#insecure && account.port === 993
    const client = new ImapFlow({
      host: account.host,
      port: account.port,
      secure,
      // Parola şifresiz hatta gönderilmez (PDF 8.9)
      ...(secure ? {} : { doSTARTTLS: !this.#insecure }),
      auth: { user: account.user, pass: account.password },
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
    })
    // Bağlantı kopması ayrıca 'error' olayı olarak da gelir; dinleyici yoksa süreç kapanır.
    client.on('error', () => {})
    try {
      await client.connect()
      const box = await client.mailboxOpen('INBOX', { readOnly: true })
      const validity = String(box.uidValidity)
      if (!cursor || cursor.validity !== validity) return { messages: [], cursor: { validity, uid: Math.max(0, box.uidNext - 1) } }
      // "n:*" aralığı yeni ileti yokken de son iletiyi döndürür; eskiler elenir.
      const found = box.exists ? (await client.search({ uid: `${cursor.uid + 1}:*` }, { uid: true })) || [] : []
      const uids = found.filter((uid) => uid > cursor.uid).sort((a, b) => a - b).slice(0, BATCH)
      const messages: IncomingMail[] = []
      if (uids.length)
        for await (const item of client.fetch(uids, { uid: true, source: { maxLength: MAX_BYTES } }, { uid: true }))
          if (item.source) messages.push(await parseIncoming(item.uid, item.source))
      messages.sort((a, b) => a.uid - b.uid)
      return { messages, cursor: { validity, uid: uids.at(-1) ?? cursor.uid } }
    } catch (error) {
      throw new Error(reasonOf(error), { cause: error })
    } finally {
      await client.logout().catch(() => client.close())
    }
  }
}

/** Ekranda gösterilecek neden: sunucunun yanıtı varsa o, yoksa ağ hatası. */
function reasonOf(error: unknown): string {
  const e = error as { authenticationFailed?: boolean; responseText?: string; code?: string; message?: string }
  if (e.authenticationFailed) return 'IMAP sunucusu kullanıcı adını ya da parolayı kabul etmedi.'
  return `IMAP sunucusuna ulaşılamadı: ${e.responseText ?? e.message ?? e.code ?? 'bilinmeyen hata'}`
}
