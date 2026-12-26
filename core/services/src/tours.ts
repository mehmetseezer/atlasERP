import { AuthorizationError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

/** Kullanıcı turların kendiliğinden başlamasını kapatınca yazılan satır */
const OFF = 'off'

export interface TourState {
  /** Turlar kendiliğinden başlasın mı */
  readonly auto: boolean
  readonly seen: ReadonlySet<string>
}

/**
 * Kullanıcının gördüğü tanıtım adımları (ADR-0062): `page:<route>`, `module:<modül>` ya da `part:<ortak parça>`.
 * Kullanıcıya aittir, şirkete bağlı değildir; başka bilgisayarda oturum açınca turlar baştan başlamaz.
 */
export class TourService {
  readonly #o: { tx: TransactionManager; context: ExecutionContext }

  constructor(options: { tx: TransactionManager; context: ExecutionContext }) {
    this.#o = options
  }

  /** Sorulan sayfa ve modülün durumu, görülmüş bütün ortak parçalarla */
  async state(items: readonly string[]): Promise<TourState> {
    const asked = [...items, OFF]
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ item: string }>(`SELECT item FROM core_tour_seen WHERE user_id = ? AND (item LIKE 'part:%' OR item IN (${asked.map(() => '?').join(', ')}))`, [this.#user(), ...asked])
    const seen = new Set(rows.map((r) => r.item))
    return { auto: !seen.delete(OFF), seen }
  }

  async markSeen(items: readonly string[]): Promise<void> {
    if (items.length) await this.#write(items)
  }

  async setAuto(on: boolean): Promise<void> {
    if (!on) return this.#write([OFF])
    const user = this.#user()
    await this.#o.tx.transaction(async (uow) => {
      await uow.connection.run('DELETE FROM core_tour_seen WHERE user_id = ? AND item = ?', [user, OFF])
    })
  }

  async #write(items: readonly string[]): Promise<void> {
    const user = this.#user()
    const now = this.#o.context.now().toISOString()
    await this.#o.tx.transaction(async (uow) => {
      for (const item of new Set(items)) await uow.connection.run('INSERT INTO core_tour_seen (user_id, item, seen_at) VALUES (?, ?, ?) ON CONFLICT (user_id, item) DO NOTHING', [user, item, now])
    })
  }

  #user(): string {
    const userId = this.#o.context.current()?.principal?.userId
    if (!userId) throw new AuthorizationError('Tanıtım turları yalnızca kullanıcılar içindir.')
    return userId
  }
}
