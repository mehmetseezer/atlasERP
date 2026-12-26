import { createHash } from 'node:crypto'
import type { Clock } from '@atlas/kernel'
import type { TransactionManager } from '@atlas/core-data'

/** Oturum verisi: JSON'a çevrilebilir değerler. */
export type SessionValues = Record<string, unknown>

export interface SessionStoreOptions {
  tx: TransactionManager
  clock: Clock
  /** Boşta kalma zaman aşımı (ms): her istekte ileri kayar. */
  idleTimeoutMs: number
  /** Mutlak zaman aşımı (ms): oturum açıldığı andan itibaren, uzatılamaz. */
  absoluteTimeoutMs: number
}

interface SessionRow {
  data: string
  idle_expires_at: string
  absolute_expires_at: string
}

/** Oturum verisinde kimliği taşıyan anahtar (Aşama 6 girişi bunu yazar). */
export const SESSION_USER_KEY = 'atlas.userId'

/** AdonisJS noktalı anahtarı iç içe saklar (`{ atlas: { userId } }`); düz anahtar da kabul edilir. */
function userIdOf(values: SessionValues): string | null {
  const nested = SESSION_USER_KEY.split('.').reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], values)
  const id = values[SESSION_USER_KEY] ?? nested
  return typeof id === 'string' ? id : null
}

/**
 * Sunucu tarafı oturum deposu (PDF 8.5): core_sessions tablosu. Oturum
 * kimliği yalnızca SHA-256 özetiyle saklanır; veritabanı sızsa bile çerez
 * değeri elde edilemez. Boşta ve mutlak zaman aşımı uygulanır; süresi dolan
 * oturum okunurken silinir (fail closed).
 *
 * AdonisJS SessionStoreContract ile aynı şekle sahiptir (read/write/destroy/
 * touch); HTTP adaptörü bu sınıfı doğrudan oturum sürücüsü olarak kullanır.
 */
export class SqliteSessionStore {
  readonly #options: SessionStoreOptions

  constructor(options: SessionStoreOptions) {
    this.#options = options
  }

  static hashId(sessionId: string): string {
    return createHash('sha256').update(sessionId, 'utf8').digest('hex')
  }

  async read(sessionId: string): Promise<SessionValues | null> {
    const idHash = SqliteSessionStore.hashId(sessionId)
    const row = await this.#options.tx
      .connectionForRead()
      .get<SessionRow>('SELECT data, idle_expires_at, absolute_expires_at FROM core_sessions WHERE id_hash = ?', [idHash])
    if (!row) return null
    const now = this.#options.clock.now().toISOString()
    if (row.idle_expires_at <= now || row.absolute_expires_at <= now) {
      await this.#delete(idHash)
      return null
    }
    try {
      const parsed = JSON.parse(row.data) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as SessionValues) : null
    } catch {
      await this.#delete(idHash)
      return null
    }
  }

  async write(sessionId: string, values: SessionValues): Promise<void> {
    const idHash = SqliteSessionStore.hashId(sessionId)
    const now = this.#options.clock.now()
    const nowIso = now.toISOString()
    const idle = new Date(now.getTime() + this.#options.idleTimeoutMs).toISOString()
    const absolute = new Date(now.getTime() + this.#options.absoluteTimeoutMs).toISOString()
    const userId = userIdOf(values)
    await this.#options.tx.transaction(async (uow) => {
      // absolute_expires_at ve created_at ilk yazımda belirlenir; sonraki yazımlar uzatamaz.
      await uow.connection.run(
        `INSERT INTO core_sessions (id_hash, data, user_id, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id_hash) DO UPDATE SET
           data = excluded.data, user_id = excluded.user_id,
           last_seen_at = excluded.last_seen_at, idle_expires_at = excluded.idle_expires_at`,
        [idHash, JSON.stringify(values), userId, nowIso, nowIso, idle, absolute]
      )
    })
  }

  async destroy(sessionId: string): Promise<void> {
    await this.#delete(SqliteSessionStore.hashId(sessionId))
  }

  async touch(sessionId: string): Promise<void> {
    const now = this.#options.clock.now()
    const idle = new Date(now.getTime() + this.#options.idleTimeoutMs).toISOString()
    await this.#options.tx.transaction(async (uow) => {
      await uow.connection.run('UPDATE core_sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id_hash = ?', [
        now.toISOString(),
        idle,
        SqliteSessionStore.hashId(sessionId),
      ])
    })
  }

  /** Süresi dolmuş oturumları temizler (scheduler Aşama 6'da çağırır). */
  async purgeExpired(): Promise<number> {
    const now = this.#options.clock.now().toISOString()
    return this.#options.tx.transaction(
      async (uow) =>
        (await uow.connection.run('DELETE FROM core_sessions WHERE idle_expires_at <= ? OR absolute_expires_at <= ?', [now, now])).changes
    )
  }

  /** Kullanıcının bütün oturumlarını siler (pasife alma, parola değişikliği). */
  async destroyByUser(userId: string): Promise<number> {
    return this.#options.tx.transaction(
      async (uow) => (await uow.connection.run('DELETE FROM core_sessions WHERE user_id = ?', [userId])).changes
    )
  }

  async #delete(idHash: string): Promise<void> {
    await this.#options.tx.transaction(async (uow) => {
      await uow.connection.run('DELETE FROM core_sessions WHERE id_hash = ?', [idHash])
    })
  }
}
