import { TooManyRequestsError, type Clock, __ } from '@atlas/kernel'

export interface LoginThrottleOptions {
  readonly clock: Clock
  /** Hesap başına serbest başarısız deneme; sonrası kademeli kilit. */
  readonly accountFreeAttempts?: number
  /** IP başına serbest başarısız deneme (hesaplar arası tarama/spray'e karşı). */
  readonly ipFreeAttempts?: number
  /** İlk kilit süresi (ms); her ek başarısızlıkta iki katına çıkar. */
  readonly baseLockMs?: number
  readonly maxLockMs?: number
  /** Başarısızlık sayacının unutulma süresi (ms): son denemeden bu kadar sonra sıfırlanır. */
  readonly windowMs?: number
  /** Kilit başladığında çağrılır (PDF 8.5: kilitleme bildirimi audit'e yazılır; audit Aşama 6). */
  readonly onLockout?: (event: { key: 'account' | 'ip'; subject: string; failures: number; lockedForMs: number }) => void
  /** Bellek sınırı: en çok bu kadar anahtar tutulur, en eskiler atılır. */
  readonly maxEntries?: number
}

interface Entry {
  failures: number
  lastFailureAt: number
  lockedUntil: number
}

/**
 * Giriş denemesi sınırlama (PDF 8.5 "Deneme sınırlama"): hesap + IP bazlı
 * kademeli kilit. Serbest deneme hakkı bitince kilit süresi her başarısızlıkta
 * ikiye katlanır (baseLockMs → maxLockMs). Başarılı giriş hesap sayacını
 * sıfırlar; IP sayacı yalnızca zamanla düşer. Kilitliyken dönen hata hesabın
 * var olup olmadığını belli etmez (kullanıcı numaralandırmasına karşı).
 *
 * Faz A tek süreç olduğundan sayaçlar bellektedir; çok instance (Faz C) için
 * paylaşımlı depo gerekir. Anahtarlar ham hesap adı değil, normalleştirilmiş hâlidir.
 */
export class LoginThrottle {
  readonly #clock: Clock
  readonly #accountFree: number
  readonly #ipFree: number
  readonly #baseLockMs: number
  readonly #maxLockMs: number
  readonly #windowMs: number
  readonly #maxEntries: number
  readonly #onLockout: NonNullable<LoginThrottleOptions['onLockout']>
  readonly #entries = new Map<string, Entry>()

  constructor(options: LoginThrottleOptions) {
    this.#clock = options.clock
    this.#accountFree = options.accountFreeAttempts ?? 5
    this.#ipFree = options.ipFreeAttempts ?? 20
    this.#baseLockMs = options.baseLockMs ?? 30_000
    this.#maxLockMs = options.maxLockMs ?? 15 * 60_000
    this.#windowMs = options.windowMs ?? 60 * 60_000
    this.#maxEntries = options.maxEntries ?? 100_000
    this.#onLockout = options.onLockout ?? (() => {})
  }

  static normalizeAccount(account: string): string {
    return account.trim().toLowerCase()
  }

  /** Deneme öncesi: hesap ya da IP kilitliyse TooManyRequestsError (429). */
  assertAllowed(attempt: { ip: string; account?: string | undefined }): void {
    const now = this.#now()
    let waitMs = 0
    for (const key of this.#keys(attempt)) {
      const entry = this.#live(key, now)
      if (entry && entry.lockedUntil > now) waitMs = Math.max(waitMs, entry.lockedUntil - now)
    }
    if (waitMs > 0) {
      throw new TooManyRequestsError(__('Giriş denemesi geçici olarak engellendi.'), { retryAfterSeconds: Math.ceil(waitMs / 1000) })
    }
  }

  recordFailure(attempt: { ip: string; account?: string | undefined }): void {
    const now = this.#now()
    for (const key of this.#keys(attempt)) {
      const entry = this.#live(key, now) ?? { failures: 0, lastFailureAt: now, lockedUntil: 0 }
      entry.failures++
      entry.lastFailureAt = now
      const free = key.startsWith('a:') ? this.#accountFree : this.#ipFree
      const over = entry.failures - free
      if (over > 0) {
        const lockedForMs = Math.min(this.#maxLockMs, this.#baseLockMs * 2 ** (over - 1))
        entry.lockedUntil = now + lockedForMs
        try {
          this.#onLockout({ key: key.startsWith('a:') ? 'account' : 'ip', subject: key.slice(2), failures: entry.failures, lockedForMs })
        } catch {
          // gözlem kancası işi bozamaz
        }
      }
      this.#entries.delete(key)
      this.#entries.set(key, entry)
    }
    this.#evict()
  }

  /** Başarılı giriş: hesap sayacı sıfırlanır (IP sayacı korunur). */
  recordSuccess(attempt: { ip: string; account?: string | undefined }): void {
    if (attempt.account) this.#entries.delete(`a:${LoginThrottle.normalizeAccount(attempt.account)}`)
  }

  get size(): number {
    return this.#entries.size
  }

  #keys(attempt: { ip: string; account?: string | undefined }): string[] {
    const keys = [`i:${attempt.ip}`]
    if (attempt.account) keys.push(`a:${LoginThrottle.normalizeAccount(attempt.account)}`)
    return keys
  }

  #live(key: string, now: number): Entry | undefined {
    const entry = this.#entries.get(key)
    if (!entry) return undefined
    if (entry.lockedUntil <= now && now - entry.lastFailureAt >= this.#windowMs) {
      this.#entries.delete(key)
      return undefined
    }
    return entry
  }

  #evict(): void {
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next().value
      if (oldest === undefined) break
      this.#entries.delete(oldest)
    }
  }

  #now(): number {
    return this.#clock.now().getTime()
  }
}
