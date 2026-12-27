import { ConflictError, NotFoundError, ValidationError, type IdGenerator, __, sourceText } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import { defineJob, EMAIL, InputReader, type CorrespondenceDraft, type JobDefinition } from '@atlas/sdk'
import type { AuditService } from '@atlas/core-security'
import type { JobQueue } from './jobs.ts'
import { maskAddress, type MailTransport } from './mail.ts'
import type { FileService, StoredFile } from './storage.ts'

export type CorrespondenceStatus = 'queued' | 'sent' | 'failed'

export interface CorrespondenceMessage {
  readonly id: string
  readonly recipient: string
  readonly subject: string
  readonly body: string
  readonly status: CorrespondenceStatus
  readonly error: string | null
  readonly authorId: string
  readonly authorName: string | undefined
  readonly createdAt: string
  readonly sentAt: string | null
  readonly attachments: ReadonlyArray<Pick<StoredFile, 'id' | 'name' | 'size'>>
}

export interface CorrespondenceServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly ids: IdGenerator
  readonly queue: JobQueue
  /** İleti ekleri burada saklanır */
  readonly files: FileService
  readonly logger: Logger
  readonly audit?: AuditService
  /** Yoksa yazışma okunur ama yeni ileti yazılamaz. */
  readonly transport?: MailTransport
  /** Yazanın adı ve yanıtların gideceği adres (kimlik kaynağı: base) */
  readonly author: (userId: string) => Promise<{ readonly name: string; readonly email: string } | undefined>
  /** Uygulama kökü (APP_URL); ileti kimliğinin alan adı buradan gelir. */
  readonly appUrl: string
}

interface Row {
  id: string
  company_id: string
  recipient: string
  subject: string
  body: string
  status: CorrespondenceStatus
  error: string | null
  message_id: string
  created_by: string
  created_at: string
  sent_at: string | null
  attachments: string
}

const SEND_ATTEMPTS = 5
const MAX_ATTACHMENTS = 10
const fileIds = (row: Row) => JSON.parse(row.attachments) as string[]
const MAIL_OFF = sourceText('Bu kurulumda e-posta gönderimi kapalı (ATLAS_MAIL_TRANSPORT).')
/** Başlıkta satır sonu ve denetim karakteri olmaz (e-posta başlığına ek satır yazılamasın). */
const ONE_LINE = /^[^\p{Cc}\u2028\u2029]*$/u

export const CorrespondenceJob = defineJob<{ messageId: string }>('core.send-correspondence')

/**
 * Kayda bağlı yazışma (ADR-0024): kayıttan dışarıya yazılan e-postalar ve gönderim durumları. İleti kaydı ile
 * kuyruk işi birlikte commit edilir; e-posta işte, transaction dışında gider. İletiler silinmez ve değişmez,
 * yalnızca durumları ilerler. Kaydı görme ve yazma yetkisi çağıran katmanda denetlenir (ActivityService gibi).
 */
export class CorrespondenceService {
  readonly #o: CorrespondenceServiceOptions

  constructor(options: CorrespondenceServiceOptions) {
    this.#o = options
    options.queue.register('core', {
      job: CorrespondenceJob as JobDefinition<unknown>,
      maxAttempts: SEND_ATTEMPTS,
      timeoutMs: 60_000,
      validate: (payload) => {
        const id = (payload as { messageId?: unknown } | null)?.messageId
        if (typeof id !== 'string' || !id || id.length > 64) throw new Error('messageId eksik')
        return { messageId: id }
      },
      handle: (payload, ctx) => this.deliver((payload as { messageId: string }).messageId, ctx.attempt),
    })
  }

  get canSend(): boolean {
    return this.#o.transport !== undefined
  }

  /** Kaydın iletileri, yeniden eskiye. */
  async list(resourceType: string, resourceId: string): Promise<CorrespondenceMessage[]> {
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>('SELECT * FROM core_messages WHERE company_id = ? AND resource_type = ? AND resource_id = ? ORDER BY created_at DESC, id DESC', [
        this.#o.context.requireCompanyId(),
        resourceType,
        resourceId,
      ])
    const names = new Map<string, string | undefined>()
    for (const id of new Set(rows.map((r) => r.created_by))) names.set(id, (await this.#o.author(id))?.name)
    return Promise.all(rows.map(async (r) => ({
      id: r.id,
      recipient: r.recipient,
      subject: r.subject,
      body: r.body,
      status: r.status,
      error: r.error,
      authorId: r.created_by,
      authorName: names.get(r.created_by),
      createdAt: r.created_at,
      sentAt: r.sent_at,
      attachments: (await Promise.all(fileIds(r).map((id) => this.#o.files.get(id, { includeHidden: true })))).map(({ id, name, size }) => ({ id, name, size })),
    })))
  }

  /** İletinin eki; ileti bu kaydın değilse ya da dosya iletide yoksa bulunamaz. */
  async attachment(resourceType: string, resourceId: string, messageId: string, fileId: string): Promise<{ file: StoredFile; data: Buffer }> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<Row>('SELECT * FROM core_messages WHERE id = ? AND company_id = ? AND resource_type = ? AND resource_id = ?', [
        messageId,
        this.#o.context.requireCompanyId(),
        resourceType,
        resourceId,
      ])
    if (!row || !fileIds(row).includes(fileId)) throw new NotFoundError(__('Ek bulunamadı.'))
    return this.#o.files.read(fileId)
  }

  /** İletiyi yazar ve gönderim kuyruğuna alır. */
  async write(resourceType: string, resourceId: string, input: unknown, attachments: CorrespondenceDraft['attachments'] = []): Promise<string> {
    const r = new InputReader(input)
    const recipient = r.text('recipient', { required: true, max: 254, pattern: EMAIL, patternMessage: __('geçerli bir e-posta adresi yazın') }) ?? ''
    const subject = r.text('subject', { required: true, max: 200, pattern: ONE_LINE, patternMessage: __('tek satır olmalı') }) ?? ''
    const body = r.text('body', { required: true, max: 20_000 }) ?? ''
    r.done()
    if (!this.canSend) throw new ValidationError(__(MAIL_OFF))
    if (attachments.length > MAX_ATTACHMENTS) throw new ValidationError(__('En çok {MAX_ATTACHMENTS} dosya eklenebilir.', { MAX_ATTACHMENTS }))
    const companyId = this.#o.context.requireCompanyId()
    const principal = this.#o.context.current()?.principal
    const author = principal?.onBehalfOf ?? principal?.id
    if (!author) throw new ValidationError(__('İletiyi yazan kullanıcı belli değil.'))
    const id = this.#o.ids.next()
    await this.#o.tx.transaction(async () => {
      const stored: string[] = []
      for (const a of attachments) stored.push((await this.#o.files.store(a)).id)
      await this.#o.tx.requireWritable().connection.run(
        `INSERT INTO core_messages (id, company_id, resource_type, resource_id, recipient, subject, body, status, message_id, created_by, created_at, attachments)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
        [id, companyId, resourceType, resourceId, recipient, subject, body, `<${id.toLowerCase()}@${new URL(this.#o.appUrl).hostname}>`, author, this.#o.context.now().toISOString(), JSON.stringify(stored)]
      )
      await this.#o.queue.enqueue(CorrespondenceJob, { messageId: id })
      await this.#o.audit?.record({ action: 'core.write-message', outcome: 'success', resourceType, resourceId })
    })
    return id
  }

  /** Gönderilemeyen iletiyi yeniden kuyruğa alır. */
  async resend(resourceType: string, resourceId: string, messageId: string): Promise<void> {
    if (!this.canSend) throw new ValidationError(__(MAIL_OFF))
    const key = [messageId, this.#o.context.requireCompanyId(), resourceType, resourceId]
    const where = 'id = ? AND company_id = ? AND resource_type = ? AND resource_id = ?'
    await this.#o.tx.transaction(async () => {
      const { connection } = this.#o.tx.requireWritable()
      // Koşullu güncelleme: iki kez basılan düğme iletiyi iki kez göndermez.
      const { changes } = await connection.run(`UPDATE core_messages SET status = 'queued', error = NULL WHERE ${where} AND status = 'failed'`, key)
      if (!changes) {
        if (await connection.get(`SELECT id FROM core_messages WHERE ${where}`, key)) throw new ConflictError(__('Yalnızca gönderilemeyen ileti yeniden gönderilir.'))
        throw new NotFoundError(__('İleti bulunamadı.'))
      }
      await this.#o.queue.enqueue(CorrespondenceJob, { messageId })
      await this.#o.audit?.record({ action: 'core.resend-message', outcome: 'success', resourceType, resourceId })
    })
  }

  /** Kuyruk işinin gövdesi. Son denemede hata iletiye yazılır; önceki denemelerde kuyruk yeniden dener. */
  async deliver(messageId: string, attempt = 1): Promise<void> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<Row>("SELECT * FROM core_messages WHERE id = ? AND company_id = ? AND status = 'queued'", [messageId, this.#o.context.requireCompanyId()])
    if (!row) return
    const { transport } = this.#o
    if (!transport) return this.#settle(row, MAIL_OFF)
    const author = await this.#o.author(row.created_by)
    try {
      const attachments = await Promise.all(fileIds(row).map((id) => this.#o.files.read(id)))
      await transport.send({
        to: row.recipient,
        subject: row.subject,
        text: row.body,
        messageId: row.message_id,
        ...(attachments.length ? { attachments: attachments.map(({ file, data }) => ({ name: file.name, mime: file.mime, data })) } : {}),
        ...(author ? { fromName: author.name } : {}),
        ...(author?.email ? { replyTo: author.email } : {}),
      })
    } catch (error) {
      if (attempt >= SEND_ATTEMPTS) await this.#settle(row, error instanceof Error ? error.message : String(error))
      throw error
    }
    await this.#settle(row)
    this.#o.logger.info('kayıt yazışması gönderildi', { messageId, to: maskAddress(row.recipient), transport: transport.name })
  }

  async #settle(row: Row, error?: string): Promise<void> {
    await this.#o.tx.transaction(async () => {
      await this.#o.tx
        .requireWritable()
        .connection.run("UPDATE core_messages SET status = ?, error = ?, sent_at = ? WHERE id = ? AND status = 'queued'", [
          error === undefined ? 'sent' : 'failed',
          error?.slice(0, 500) ?? null,
          error === undefined ? this.#o.context.now().toISOString() : null,
          row.id,
        ])
    })
  }
}
