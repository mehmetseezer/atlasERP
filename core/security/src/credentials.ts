import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { ValidationError, type Clock } from '@atlas/kernel'
import type { TransactionManager } from '@atlas/core-data'

const scrypt = (password: string, salt: Buffer, keylen: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, keylen, options, (error, key) => (error ? reject(error) : resolve(key)))
  )

/** scrypt parametreleri (OWASP 2025: N=2^17, r=8, p=1 ≈ 128 MiB; tek süreç için 2^15 ≈ 32 MiB). */
const DEFAULT_COST = { N: 2 ** 15, r: 8, p: 1 }
const KEY_LENGTH = 32
const MIN_LENGTH = 10
const MAX_LENGTH = 256

export interface PasswordPolicyIssue {
  readonly path: string
  readonly message: string
}

/** Parola kuralı (PDF 8.5): 10-256 karakter, boşluktan ibaret olamaz, e-postayı içeremez. */
export function checkPassword(password: string, context: { email?: string } = {}): PasswordPolicyIssue[] {
  const issues: PasswordPolicyIssue[] = []
  if (password.length < MIN_LENGTH) issues.push({ path: 'password', message: `en az ${MIN_LENGTH} karakter olmalı` })
  if (password.length > MAX_LENGTH) issues.push({ path: 'password', message: `en çok ${MAX_LENGTH} karakter olabilir` })
  if (password.trim().length === 0) issues.push({ path: 'password', message: 'yalnızca boşluktan oluşamaz' })
  const local = context.email?.split('@')[0]?.toLowerCase()
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) {
    issues.push({ path: 'password', message: 'e-posta adresinizi içeremez' })
  }
  return issues
}

/** `scrypt$N$r$p$salt$hash` (base64url). */
export async function hashPassword(password: string, cost = DEFAULT_COST): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { ...cost, maxmem: 256 * cost.N * cost.r })
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [N, r, p] = parts.slice(1, 4).map(Number) as [number, number, number]
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0) || N > 2 ** 20) return false
  const expected = Buffer.from(parts[5]!, 'base64url')
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(parts[4]!, 'base64url'), expected.length, {
    N,
    r,
    p,
    maxmem: 256 * N * r,
  })
  return key.length === expected.length && timingSafeEqual(key, expected)
}

/**
 * Parola deposu (PDF 8.5). Kullanıcı kaydı Base'te, parola özeti Core'da
 * (core_credentials) durur; hiçbir modül özeti okuyamaz, yalnızca doğrulatır.
 * Kullanıcı yoksa da sahte doğrulama yapılır (süre farkından hesap tahmini yapılmasın).
 */
export class CredentialStore {
  readonly #tx: TransactionManager
  readonly #clock: Clock
  readonly #cost: typeof DEFAULT_COST
  #dummy: Promise<string> | undefined

  constructor(options: { tx: TransactionManager; clock: Clock; cost?: typeof DEFAULT_COST }) {
    this.#tx = options.tx
    this.#clock = options.clock
    this.#cost = options.cost ?? DEFAULT_COST
  }

  async setPassword(userId: string, password: string, options: { mustChange?: boolean; email?: string } = {}): Promise<void> {
    const issues = checkPassword(password, options)
    if (issues.length > 0) throw new ValidationError('Parola kurala uymuyor.', issues)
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
    return (await verifyPassword(password, row.password_hash)) ? { mustChange: row.must_change === 1 } : undefined
  }

  async remove(userId: string): Promise<void> {
    await this.#tx.transaction(async (uow) => {
      await uow.connection.run('DELETE FROM core_credentials WHERE user_id = ?', [userId])
    })
  }
}
