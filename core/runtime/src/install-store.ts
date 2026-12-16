import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

/** PDF 5.3 kurulum durumu (veritabanında kalıcı). NOT_INSTALLED = core_modules'te satır yok. */
export type InstallState = 'NOT_INSTALLED' | 'INSTALLED' | 'ENABLED' | 'DISABLED' | 'UNINSTALLED'

export interface InstalledModule {
  readonly id: string
  readonly version: string
  readonly state: Exclude<InstallState, 'NOT_INSTALLED'>
  readonly installedAt: string
  readonly updatedAt: string
}

/** core_modules tablosu üzerinde kurulum durumu deposu. */
export class ModuleInstallStore {
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext

  constructor(options: { tx: TransactionManager; context: ExecutionContext }) {
    this.#tx = options.tx
    this.#context = options.context
  }

  async list(): Promise<InstalledModule[]> {
    const rows = await this.#tx
      .connectionForRead()
      .all<{ id: string; version: string; state: InstalledModule['state']; installed_at: string; updated_at: string }>(
        'SELECT id, version, state, installed_at, updated_at FROM core_modules ORDER BY id'
      )
    return rows.map((r) => ({ id: r.id, version: r.version, state: r.state, installedAt: r.installed_at, updatedAt: r.updated_at }))
  }

  async stateOf(id: string): Promise<InstallState> {
    return (await this.list()).find((m) => m.id === id)?.state ?? 'NOT_INSTALLED'
  }

  /** Aktif yazma UoW'u içinde çağrılmalıdır. */
  async upsert(id: string, version: string, state: InstalledModule['state']): Promise<void> {
    const uow = this.#tx.requireWritable()
    const now = this.#context.now().toISOString()
    await uow.connection.run(
      `INSERT INTO core_modules (id, version, state, installed_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET version = excluded.version, state = excluded.state, updated_at = excluded.updated_at`,
      [id, version, state, now, now]
    )
  }
}
