import { AuthorizationError, NotFoundError, ValidationError, type IdGenerator, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

export interface SavedView {
  readonly id: string
  readonly listKey: string
  readonly name: string
  readonly state: unknown
  readonly ownerId: string
  readonly shared: boolean
  readonly isDefault: boolean
  readonly updatedAt: string
}

interface Row {
  id: string
  list_key: string
  name: string
  state: string
  owner_id: string
  shared: number
  is_default: number
  updated_at: string
}

const LIST_KEY = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]*$/

const toView = (r: Row): SavedView => ({
  id: r.id,
  listKey: r.list_key,
  name: r.name,
  state: JSON.parse(r.state) as unknown,
  ownerId: r.owner_id,
  shared: r.shared === 1,
  isDefault: r.is_default === 1,
  updatedAt: r.updated_at,
})

/**
 * Kayıtlı liste görünümleri: filtre, kolon ve sıralama durumu (JSON). Kullanıcıya özeldir veya
 * şirket içinde paylaşılır; yalnızca sahibi değiştirir. Kullanıcının bir listede tek varsayılanı olur.
 */
export class SavedViewService {
  readonly #o: { tx: TransactionManager; context: ExecutionContext; ids: IdGenerator }

  constructor(options: { tx: TransactionManager; context: ExecutionContext; ids: IdGenerator }) {
    this.#o = options
  }

  /** Kullanıcının kendi görünümleri ve şirkette paylaşılanlar. */
  async list(listKey: string): Promise<SavedView[]> {
    const { companyId, userId } = this.#who()
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT * FROM core_saved_views WHERE company_id = ? AND list_key = ? AND (owner_id = ? OR shared = 1)
          ORDER BY owner_id = ? DESC, name`,
        [companyId, listKey, userId, userId]
      )
    return rows.map(toView)
  }

  async save(input: { listKey: string; name: string; state: unknown; shared?: boolean; isDefault?: boolean; id?: string }): Promise<SavedView> {
    const { companyId, userId } = this.#who()
    if (!LIST_KEY.test(input.listKey)) throw new ValidationError(__('Geçersiz liste anahtarı: {listKey}', { listKey: input.listKey }))
    const name = input.name?.trim()
    if (!name || name.length > 80) throw new ValidationError(__('Görünüm adı 1-80 karakter olmalı.'))
    const state = JSON.stringify(input.state ?? {})
    if (state.length > 16_000) throw new ValidationError(__('Görünüm durumu çok büyük.'))
    const now = this.#o.context.now().toISOString()
    return this.#o.tx.transaction(async (uow) => {
      if (input.isDefault) {
        await uow.connection.run('UPDATE core_saved_views SET is_default = 0 WHERE company_id = ? AND list_key = ? AND owner_id = ?', [
          companyId,
          input.listKey,
          userId,
        ])
      }
      let id = input.id
      if (id) {
        const existing = await uow.connection.get<Row>('SELECT * FROM core_saved_views WHERE id = ? AND company_id = ?', [id, companyId])
        if (!existing) throw new NotFoundError(__('Görünüm bulunamadı.'))
        if (existing.owner_id !== userId) throw new AuthorizationError(__('Yalnızca kendi görünümlerinizi değiştirebilirsiniz.'))
        await uow.connection.run('UPDATE core_saved_views SET name = ?, state = ?, shared = ?, is_default = ?, updated_at = ? WHERE id = ?', [
          name,
          state,
          input.shared ? 1 : 0,
          input.isDefault ? 1 : 0,
          now,
          id,
        ])
      } else {
        id = this.#o.ids.next()
        await uow.connection.run(
          `INSERT INTO core_saved_views (id, company_id, owner_id, list_key, name, state, shared, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, companyId, userId, input.listKey, name, state, input.shared ? 1 : 0, input.isDefault ? 1 : 0, now, now]
        )
      }
      return toView((await uow.connection.get<Row>('SELECT * FROM core_saved_views WHERE id = ?', [id]))!)
    })
  }

  async remove(id: string): Promise<void> {
    const { companyId, userId } = this.#who()
    await this.#o.tx.transaction(async (uow) => {
      const r = await uow.connection.run('DELETE FROM core_saved_views WHERE id = ? AND company_id = ? AND owner_id = ?', [id, companyId, userId])
      if (r.changes === 0) throw new NotFoundError(__('Görünüm bulunamadı veya size ait değil.'))
    })
  }

  /** Kullanıcının bu listedeki varsayılan görünümü. */
  async defaultFor(listKey: string): Promise<SavedView | undefined> {
    const { companyId, userId } = this.#who()
    const row = await this.#o.tx
      .connectionForRead()
      .get<Row>('SELECT * FROM core_saved_views WHERE company_id = ? AND list_key = ? AND owner_id = ? AND is_default = 1', [companyId, listKey, userId])
    return row ? toView(row) : undefined
  }

  #who(): { companyId: string; userId: string } {
    const companyId = this.#o.context.requireCompanyId()
    const p = this.#o.context.current()?.principal
    const userId = p?.userId
    if (!userId) throw new AuthorizationError(__('Kayıtlı görünümler yalnızca kullanıcılar içindir.'))
    return { companyId, userId }
  }
}
