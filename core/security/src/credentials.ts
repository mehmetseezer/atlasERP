import { argon2 as argon2Cb, randomBytes, timingSafeEqual } from 'node:crypto'
import { ValidationError, type Clock, __ } from '@atlas/kernel'
import type { TransactionManager } from '@atlas/core-data'

/** Argon2id parametreleri (PDF 8.5; OWASP: m=19 MiB, t=2, p=1). */
export interface Argon2Cost {
  readonly memory: number
  readonly passes: number
  readonly parallelism: number
}
const DEFAULT_COST: Argon2Cost = { memory: 19_456, passes: 2, parallelism: 1 }
const TAG_LENGTH = 32
const MIN_LENGTH = 12
const MAX_LENGTH = 256

const argon2 = (password: string, nonce: Buffer, cost: Argon2Cost, tagLength: number) =>
  new Promise<Buffer>((resolve, reject) =>
    argon2Cb('argon2id', { message: password.normalize('NFKC'), nonce, tagLength, ...cost }, (error, key) =>
      error ? reject(error) : resolve(key)
    )
  )

/**
 * Yaygın parola listelerinin başı (PDF 8.5 "yaygın/sızdırılmış parola reddi").
 * Karşılaştırma küçük harfle ve sondaki rakam/işaretler atılarak yapılır
 * ("Qwerty123!" → "qwerty"). Sızıntı veritabanı sorgusu (HIBP) ağ gerektirdiği için sonraki faz.
 */
const COMMON = new Set([
  'password', 'parola', 'sifre', 'şifre', 'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbnm', 'abc', 'abcdef',
  'letmein', 'welcome', 'admin', 'administrator', 'iloveyou', 'monkey', 'dragon', 'football', 'baseball', 'master',
  'sunshine', 'princess', 'trustno', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'changeme', 'default', 'secret', 'login',
  'galatasaray', 'fenerbahce', 'fenerbahçe', 'besiktas', 'beşiktaş', 'trabzonspor', 'istanbul', 'ankara', 'turkiye',
  'türkiye', 'yonetici', 'yönetici', 'deneme', 'test', 'atlas', 'atlaserp', 'erp',
])
const TRAILING = /[\d\W_]+$/u
const REPEATED = /^(.)\1+$/u
const SEQUENCE = /^(0123456789|1234567890|9876543210)/

const isCommon = (password: string) => {
  const core = password.toLowerCase().replace(TRAILING, '')
  return core === '' || COMMON.has(core) || REPEATED.test(password) || SEQUENCE.test(password)
}

export interface PasswordPolicyIssue {
  readonly path: string
  readonly message: string
}

/** Parola kuralı (PDF 8.5): 12-256 karakter, yaygın parola olamaz, e-postayı içeremez. */
export function checkPassword(password: string, context: { email?: string } = {}): PasswordPolicyIssue[] {
  const issues: PasswordPolicyIssue[] = []
  if (password.length < MIN_LENGTH) issues.push({ path: 'password', message: __('en az {MIN_LENGTH} karakter olmalı', { MIN_LENGTH }) })
  if (password.length > MAX_LENGTH) issues.push({ path: 'password', message: __('en çok {MAX_LENGTH} karakter olabilir', { MAX_LENGTH }) })
  if (password.trim().length === 0) issues.push({ path: 'password', message: __('yalnızca boşluktan oluşamaz') })
  else if (isCommon(password)) issues.push({ path: 'password', message: __('çok yaygın bir parola; tahmin edilmesi kolay') })
  const local = context.email?.split('@')[0]?.toLowerCase()
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) {
    issues.push({ path: 'password', message: __('e-posta adresinizi içeremez') })
  }
  return issues
}

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '')

/** PHC biçimi: `$argon2id$v=19$m=19456,t=2,p=1$<tuz>$<özet>` (base64, dolgusuz). */
export async function hashPassword(password: string, cost: Argon2Cost = DEFAULT_COST): Promise<string> {
  const salt = randomBytes(16)
  const key = await argon2(password, salt, cost, TAG_LENGTH)
  return `$argon2id$v=19$m=${cost.memory},t=${cost.passes},p=${cost.parallelism}$${b64(salt)}$${b64(key)}`
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const m = PHC.exec(stored)
  if (!m) return false
  const [memory, passes, parallelism] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (memory < 8 || memory > 1_048_576 || passes < 1 || passes > 10 || parallelism < 1 || parallelism > 16) return false
  const expected = Buffer.from(m[5]!, 'base64')
  if (expected.length < 16 || expected.length > 64) return false
  const key = await argon2(password, Buffer.from(m[4]!, 'base64'), { memory, passes, parallelism }, expected.length)
  return timingSafeEqual(key, expected)
}

/** Kayıtlı özetin parametreleri güncel değerden zayıfsa yeniden özetlenmeli. */
export function needsRehash(stored: string, cost: Argon2Cost = DEFAULT_COST): boolean {
  const m = PHC.exec(stored)
  return !m || Number(m[1]) < cost.memory || Number(m[2]) < cost.passes
}

/**
 * Parola deposu (PDF 8.5). Kullanıcı kaydı Base'te, Argon2id özeti Core'da
 * (core_credentials) durur; hiçbir modül özeti okuyamaz, yalnızca doğrulatır.
 * Kullanıcı yoksa da sahte doğrulama yapılır (süre farkından hesap tahmini yapılmasın).
 */
export class CredentialStore {
  readonly #tx: TransactionManager
  readonly #clock: Clock
  readonly #cost: Argon2Cost
  #dummy: Promise<string> | undefined

  constructor(options: { tx: TransactionManager; clock: Clock; cost?: Argon2Cost }) {
    this.#tx = options.tx
    this.#clock = options.clock
    this.#cost = options.cost ?? DEFAULT_COST
  }

  async setPassword(userId: string, password: string, options: { mustChange?: boolean; email?: string } = {}): Promise<void> {
    const issues = checkPassword(password, options)
    if (issues.length > 0) throw new ValidationError(__('Parola kurala uymuyor.'), issues)
    const hash = await hashPassword(password, this.#cost)
    await this.#tx.transaction(async (uow) => {
      await uow.connection.run(
        `INSERT INTO core_credentials (user_id, password_hash, must_change, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash,
           must_change = excluded.must_change, updated_at = excluded.updated_at`,
        [userId, hash, options.mustChange ? 1 : 0, this.#clock.now().toISOString()]
      )
    })
  }

  async hasPassword(userId: string): Promise<boolean> {
    const row = await this.#tx.connectionForRead().get('SELECT 1 AS x FROM core_credentials WHERE user_id = ?', [userId])
    return row !== undefined
  }

  /** Doğruysa `{ mustChange }`, yanlışsa undefined. */
  async verify(userId: string | undefined, password: string): Promise<{ mustChange: boolean } | undefined> {
    const row = userId
      ? await this.#tx
          .connectionForRead()
          .get<{ password_hash: string; must_change: number }>(
            'SELECT password_hash, must_change FROM core_credentials WHERE user_id = ?',
            [userId]
          )
      : undefined
    if (!row) {
      this.#dummy ??= hashPassword('atlas-dummy-password', this.#cost)
      await verifyPassword(password, await this.#dummy)
      return undefined
    }
    if (!(await verifyPassword(password, row.password_hash))) return undefined
    if (needsRehash(row.password_hash, this.#cost)) {
      const hash = await hashPassword(password, this.#cost)
      await this.#tx.transaction(async (uow) => {
        await uow.connection.run('UPDATE core_credentials SET password_hash = ? WHERE user_id = ?', [hash, userId!])
      })
    }
    return { mustChange: row.must_change === 1 }
  }

  async remove(userId: string): Promise<void> {
    await this.#tx.transaction(async (uow) => {
      await uow.connection.run('DELETE FROM core_credentials WHERE user_id = ?', [userId])
    })
  }
}
