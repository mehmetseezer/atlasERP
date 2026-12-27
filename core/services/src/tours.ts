import { AuthorizationError, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

/** `core_tour_seen` satırı: tur ana sayfada kendiliğinden gösterildi */
const HOME = 'page:home'

/**
 * Tanıtım turu kullanıcıya ana sayfada bir kez kendiliğinden gösterilir (ADR-0062). Kayıt kullanıcıya aittir, şirkete bağlı
 * değildir; başka bilgisayarda oturum açınca tur yeniden başlamaz.
 */
export class TourService {
  readonly #o: { tx: TransactionManager; context: ExecutionContext }

  constructor(options: { tx: TransactionManager; context: ExecutionContext }) {
    this.#o = options
  }

  async introduced(): Promise<boolean> {
    const row = await this.#o.tx.connectionForRead().get('SELECT 1 FROM core_tour_seen WHERE user_id = ? AND item = ?', [this.#user(), HOME])
    return row !== undefined
  }

  async markIntroduced(): Promise<void> {
    const user = this.#user()
    const now = this.#o.context.now().toISOString()
    await this.#o.tx.transaction(async (uow) => {
      await uow.connection.run('INSERT INTO core_tour_seen (user_id, item, seen_at) VALUES (?, ?, ?) ON CONFLICT (user_id, item) DO NOTHING', [user, HOME, now])
    })
  }

  #user(): string {
    const userId = this.#o.context.current()?.principal?.userId
    if (!userId) throw new AuthorizationError(__('Tanıtım turları yalnızca kullanıcılar içindir.'))
    return userId
  }
}
