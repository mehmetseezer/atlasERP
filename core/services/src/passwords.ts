import { createHash, randomBytes } from 'node:crypto'
import { ValidationError, __ } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { AuditService, CredentialStore, SqliteSessionStore } from '@atlas/core-security'
import { defineJob, type JobDefinition } from '@atlas/sdk'
import type { JobQueue } from './jobs.ts'
import type { MailRecipient } from './notification-mailer.ts'
import { escapeHtml, maskAddress, type MailTransport } from './mail.ts'

export const PasswordResetMailJob = defineJob<{ userId: string | null }>('core.password-reset-mail')

const TOKEN = /^[A-Za-z0-9_-]{43}$/
const VALID_MINUTES = 60
/** Aynı kullanıcıya bu süre içinde ikinci bağlantı gönderilmez. */
const RESEND_MS = 2 * 60_000

export interface PasswordServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly queue: JobQueue
  readonly credentials: CredentialStore
  readonly sessions: SqliteSessionStore
  readonly audit: AuditService
  readonly logger: Logger
  /** Kimlik kaynağı (base) */
  readonly user: (userId: string) => Promise<MailRecipient | undefined>
  /** Yoksa sıfırlama bağlantısı gönderilemez; parolayı yönetici belirler. */
  readonly transport?: MailTransport
  /** Bağlantının kökü (APP_URL); istekteki Host başlığına güvenilmez. */
  readonly appUrl: string
}

/**
 * Kullanıcının kendi parolası (ADR-0057): değiştirme ve e-posta bağlantısıyla sıfırlama. Bağlantı tek kullanımlıktır,
 * veritabanında yalnızca özeti durur ve gönderim anında üretilir; kuyruk kaydı da onu taşımaz.
 */
export class PasswordService {
  readonly #o: PasswordServiceOptions

  constructor(options: PasswordServiceOptions) {
    this.#o = options
    options.queue.register('core', {
      job: PasswordResetMailJob as JobDefinition<unknown>,
      maxAttempts: 4,
      timeoutMs: 60_000,
      validate: (payload) => {
        const userId = (payload as { userId?: unknown } | null)?.userId ?? null
        if (userId !== null && (typeof userId !== 'string' || userId.length === 0 || userId.length > 64)) throw new Error('userId geçersiz')
        return { userId }
      },
      handle: async (payload) => {
        const { userId } = payload as { userId: string | null }
        if (userId) await this.sendResetLink(userId)
      },
    })
  }

  /** `log` taşıyıcısı gerçekten göndermez; kullanıcıya bağlantı sözü verilmez. */
  get canReset(): boolean {
    return this.#o.transport !== undefined && this.#o.transport.name !== 'log'
  }

  /** Mevcut parolayı çağıran doğrular. Kullanıcının bütün oturumları kapanır. */
  async change(userId: string, current: string, next: string): Promise<void> {
    if (next === current) throw new ValidationError(__('Parola kurala uymuyor.'), [{ path: 'password', message: __('mevcut paroladan farklı olmalı') }])
    await this.#o.tx.transaction(() => this.#set(userId, next, 'auth.password-change'))
  }

  /** Hesap yoksa da aynı iş kuyruğa girer: yanıt ve süresi hesabın varlığını belli etmez. */
  async requestReset(userId: string | undefined): Promise<void> {
    await this.#o.queue.enqueue(PasswordResetMailJob, { userId: userId ?? null }, { uniqueKey: `password-reset:${userId ?? 'none'}`, companyId: null })
  }

  /** Kuyruk işinin gövdesi */
  async sendResetLink(userId: string): Promise<'sent' | 'skipped'> {
    const { tx, transport, context, logger } = this.#o
    const user = await this.#o.user(userId)
    if (!transport || !user?.isActive || !user.email) return 'skipped'
    const now = context.now()
    const token = randomBytes(32).toString('base64url')
    const issued = await tx.transaction(async ({ connection }) => {
      await connection.run('DELETE FROM core_password_resets WHERE expires_at <= ?', [now.toISOString()])
      const recent = await connection.get('SELECT 1 AS x FROM core_password_resets WHERE user_id = ? AND created_at > ?', [
        userId,
        new Date(now.getTime() - RESEND_MS).toISOString(),
      ])
      if (recent) return false
      await connection.run(
        `INSERT INTO core_password_resets (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at`,
        [userId, hash(token), now.toISOString(), new Date(now.getTime() + VALID_MINUTES * 60_000).toISOString()]
      )
      return true
    })
    if (!issued) return 'skipped'
    const url = new URL(`/password/reset/${token}`, this.#o.appUrl).toString()
    const note = __('Bağlantı {VALID_MINUTES} dakika geçerlidir ve bir kez kullanılabilir. Bu isteği siz yapmadıysanız iletiyi dikkate almayın; parolanız değişmez.', { VALID_MINUTES })
    try {
      await transport.send({
        to: user.email,
        subject: __('[Atlas] Parola sıfırlama'),
        text: [__('Merhaba {name},', { name: user.name }), '', __('Yeni parolanızı belirlemek için bağlantıyı açın:'), url, '', note].join('\n'),
        html: [
          `<p>Merhaba ${escapeHtml(user.name)},</p>`,
          `<p><a href="${escapeHtml(url)}">Yeni parola belirle</a></p>`,
          `<p style="color:#666;font-size:12px">${note}</p>`,
        ].join('\n'),
      })
    } catch (error) {
      // Ulaşmamış bağlantı yeniden denemeyi engellemesin
      await tx.transaction(({ connection }) => connection.run('DELETE FROM core_password_resets WHERE token_hash = ?', [hash(token)]))
      throw error
    }
    logger.info('parola sıfırlama bağlantısı gönderildi', { userId, to: maskAddress(user.email), transport: transport.name })
    return 'sent'
  }

  /** Bağlantı geçerliyse kullanıcısı */
  async resetUser(token: string): Promise<string | undefined> {
    if (!TOKEN.test(token)) return undefined
    const row = await this.#o.tx
      .connectionForRead()
      .get<{ user_id: string }>('SELECT user_id FROM core_password_resets WHERE token_hash = ? AND expires_at > ?', [
        hash(token),
        this.#o.context.now().toISOString(),
      ])
    return row && (await this.#o.user(row.user_id))?.isActive ? row.user_id : undefined
  }

  /** Bağlantıyı kullanır; geçersizse false. Kurala uymayan parola bağlantıyı tüketmez. */
  async reset(token: string, password: string): Promise<boolean> {
    const userId = await this.resetUser(token)
    if (!userId) return false
    return this.#o.tx.transaction(async ({ connection }) => {
      const { changes } = await connection.run('DELETE FROM core_password_resets WHERE token_hash = ?', [hash(token)])
      if (changes !== 1) return false
      await this.#set(userId, password, 'auth.password-reset')
      return true
    })
  }

  async #set(userId: string, password: string, action: string): Promise<void> {
    const user = await this.#o.user(userId)
    await this.#o.credentials.setPassword(userId, password, user ? { email: user.email } : {})
    await this.#o.sessions.destroyByUser(userId)
    await this.#o.tx.requireWritable().connection.run('DELETE FROM core_password_resets WHERE user_id = ?', [userId])
    await this.#o.audit.record({ action, outcome: 'success', resourceType: 'user', resourceId: userId })
  }
}

const hash = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex')
