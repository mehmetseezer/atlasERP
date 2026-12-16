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

  list(): InstalledModule[] {
    return this.#tx
      .connectionForRead()
      .all<{ id: string; version: string; state: InstalledModule['state']; installed_at: string; updated_at: string }>(
        'SELECT id, version, state, installed_at, updated_at FROM core_modules ORDER BY id'
      )
      .map((r) => ({ id: r.id, version: r.version, state: r.state, installedAt: r.installed_at, updatedAt: r.updated_at }))
  }

  stateOf(id: string): InstallState {
    return this.list().find((m) => m.id === id)?.state ?? 'NOT_INSTALLED'
  }

  /** Aktif yazma UoW'u içinde çağrılmalıdır. */
  upsert(id: string, version: string, state: InstalledModule['state']): void {
    const uow = this.#tx.requireWritable()
    const now = this.#context.now().toISOString()
    uow.connection.run(
      `INSERT INTO core_modules (id, version, state, installed_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET version = excluded.version, state = excluded.state, updated_at = excluded.updated_at`,
      [id, version, state, now, now]
    )
  }
}
