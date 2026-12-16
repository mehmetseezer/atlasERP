import { InfrastructureError, type IdGenerator } from '@atlas/kernel'
import type { ActiveTransaction, ExecutionContext } from '@atlas/core-kernel'
import { LucidConnection, type SqlConnection } from './connection.ts'
import type { SqliteDatabaseManager } from './database-manager.ts'

export type UnitOfWorkState = 'ACTIVE' | 'COMMITTED' | 'ROLLED_BACK'

/** Outbox'a yazılacak integration event; zarfın geri kalanı commit öncesi doldurulur (PDF 6.3). */
export interface OutboxEventInput {
  /** Tam ad: <modül>.<olay>.v<n> */
  readonly name: string
  readonly payload: unknown
  /** Verilmezse Execution Context'teki companyId kullanılır. */
  readonly companyId?: string | null
  /** Sıralama anahtarı; verilmezse olay kimliği (kendi başına bir sıra). */
  readonly aggregateId?: string
  /** Bu olayı tetikleyen olayın kimliği (tüketici içinden yayımlandıysa). */
  readonly causationId?: string | null
}

const EVENT_NAME = /^([a-z][a-z0-9_]*\.[a-z][a-z0-9-]*)\.v([1-9][0-9]*)$/

/**
 * Unit of Work (PDF 3.5, 7.7): tek transaction sınırı. Commit'ten hemen önce
 * toplanan olaylar aynı transaction'da core_outbox'a yazılır; hata olursa
 * aggregate değişiklikleri ile outbox kayıtları birlikte geri alınır.
 */
export class UnitOfWork implements ActiveTransaction {
  readonly id: string
  readonly readOnly: boolean
  readonly connection: SqlConnection
  #state: UnitOfWorkState = 'ACTIVE'
  readonly #events: OutboxEventInput[] = []
  readonly #afterCommit: Array<() => void | Promise<void>> = []

  constructor(id: string, connection: SqlConnection, readOnly: boolean) {
    this.id = id
    this.connection = connection
    this.readOnly = readOnly
  }

  get state(): UnitOfWorkState {
    return this.#state
  }

  get pendingEvents(): readonly OutboxEventInput[] {
    return this.#events
  }

  recordEvent(event: OutboxEventInput): void {
    this.#assertActive()
    if (this.readOnly) throw new InfrastructureError('Salt-okunur transaction olay yayımlayamaz.')
    this.#events.push(event)
  }

  /** Commit başarılı olduktan sonra çalışır (örn. dispatcher'ı uyandır). Rollback'te çalışmaz. */
  afterCommit(callback: () => void | Promise<void>): void {
    this.#assertActive()
    this.#afterCommit.push(callback)
  }

  /** @internal TransactionManager tarafından çağrılır. */
  markCommitted(): Array<() => void | Promise<void>> {
    this.#state = 'COMMITTED'
    return this.#afterCommit.splice(0)
  }

  /** @internal */
  markRolledBack(): void {
    this.#state = 'ROLLED_BACK'
    this.#events.length = 0
    this.#afterCommit.length = 0
  }

  #assertActive(): void {
    if (this.#state !== 'ACTIVE') throw new InfrastructureError(`Unit of Work ${this.#state} durumunda.`)
  }
}

export type Propagation = 'REQUIRED' | 'REQUIRES_NEW'

export interface TransactionOptions {
  /** REQUIRED (varsayılan): aktif transaction'a katılır. REQUIRES_NEW: ayrı transaction ister (PDF 7.7). */
  propagation?: Propagation
  /** Tutarlı okuma için salt-okunur transaction (okuma havuzunda). */
  readOnly?: boolean
}

export interface TransactionManagerOptions {
  database: SqliteDatabaseManager
  context: ExecutionContext
  ids: IdGenerator
  onAfterCommitError?: (error: unknown) => void
  /**
   * Yazma kilidini bu süreden (ms) uzun tutan transaction'lar bildirilir
   * (yavaş transaction diğer yazmaları bekletir; PDF 7.2, 7.7). 0 = kapalı.
   */
  slowTransactionMs?: number
  onSlowTransaction?: (info: { uowId: string; heldMs: number; committed: boolean }) => void
}

export type OutboxListener = () => void

/**
 * Transaction'ı açan/kapatan tek yer. Command Bus her handler'ı bununla
 * sarar; domain ve application kodu transaction yönetmez. Aktif UoW
 * Execution Context üzerinden taşınır, repository'ler otomatik katılır.
 */
export class TransactionManager {
  readonly #db: SqliteDatabaseManager
  readonly #context: ExecutionContext
  readonly #ids: IdGenerator
  readonly #onAfterCommitError: (error: unknown) => void
  readonly #slowTransactionMs: number
  readonly #onSlowTransaction: NonNullable<TransactionManagerOptions['onSlowTransaction']>
  readonly #outboxListeners = new Set<OutboxListener>()

  constructor(options: TransactionManagerOptions) {
    this.#db = options.database
    this.#context = options.context
    this.#ids = options.ids
    this.#onAfterCommitError = options.onAfterCommitError ?? (() => {})
    this.#slowTransactionMs = options.slowTransactionMs ?? 0
    this.#onSlowTransaction = options.onSlowTransaction ?? (() => {})
  }

  /**
   * Outbox'a olay yazan bir transaction commit edildiğinde çağrılır (PDF 6.5:
   * commit sonrası süreç içi bildirim; dispatcher'ı polling beklemeden uyandırır).
   */
  onOutboxCommitted(listener: OutboxListener): () => void {
    this.#outboxListeners.add(listener)
    return () => this.#outboxListeners.delete(listener)
  }

  /** Aktif veritabanının dialect'i (capability sorguları için; PDF 7.4). */
  get dialect(): SqliteDatabaseManager['dialect'] {
    return this.#db.dialect
  }

  /** Execution Context'teki aktif UoW (yoksa undefined). */
  current(): UnitOfWork | undefined {
    const uow = this.#context.current()?.uow
    return uow instanceof UnitOfWork && uow.state === 'ACTIVE' ? uow : undefined
  }

  /** Aktif UoW'un bağlantısı; yoksa okuma bağlantısı. */
  connectionForRead(): SqlConnection {
    return this.current()?.connection ?? this.#db.reader()
  }

  /** Yazma için aktif yazma UoW'u zorunludur. */
  requireWritable(): UnitOfWork {
    const uow = this.current()
    if (!uow) throw new InfrastructureError('Yazma işlemi yalnızca bir Unit of Work içinde yapılabilir.')
    if (uow.readOnly) throw new InfrastructureError('Salt-okunur transaction içinde yazma yapılamaz.')
    return uow
  }

  async transaction<T>(fn: (uow: UnitOfWork) => Promise<T> | T, options: TransactionOptions = {}): Promise<T> {
    const propagation = options.propagation ?? 'REQUIRED'
    const readOnly = options.readOnly ?? false
    const active = this.current()

    if (active) {
      if (propagation === 'REQUIRED') {
        if (active.readOnly && !readOnly) {
          throw new InfrastructureError('Salt-okunur transaction içinden yazma transaction’ı açılamaz.')
        }
        return fn(active)
      }
      if (!readOnly && !this.#db.dialect.capabilities.multiWriter && !active.readOnly) {
        throw new InfrastructureError(
          'REQUIRES_NEW: SQLite tek yazarlıdır; aktif yazma transaction’ı varken ikinci bir yazma transaction’ı açılamaz. ' +
            'İşi commit sonrasına (afterCommit/outbox) taşıyın.'
        )
      }
    }

    return readOnly ? this.#runReadOnly(fn) : this.#runWrite(fn)
  }

  async #runWrite<T>(fn: (uow: UnitOfWork) => Promise<T> | T): Promise<T> {
    const release = await this.#db.acquireWriteLock()
    const lockedAt = performance.now()
    let afterCommit: Array<() => void | Promise<void>>
    let result: T
    let uowId = ''
    let committed = false
    try {
      let trx
      try {
        trx = await this.#db.beginWrite()
      } catch (error) {
        throw mapIfDriverError(this.#db, error)
      }
      const uow = new UnitOfWork(this.#ids.next(), new LucidConnection(trx, false), false)
      uowId = uow.id
      try {
        result = await this.#withUow(uow, () => fn(uow))
        const flushed = await this.#flushOutbox(uow)
        await trx.commit()
        committed = true
        afterCommit = uow.markCommitted()
        if (flushed > 0) for (const listener of this.#outboxListeners) afterCommit.push(listener)
      } catch (error) {
        await rollbackQuietly(trx)
        uow.markRolledBack()
        throw mapIfDriverError(this.#db, error)
      }
    } finally {
      release()
      const heldMs = performance.now() - lockedAt
      if (this.#slowTransactionMs > 0 && heldMs >= this.#slowTransactionMs) {
        try {
          this.#onSlowTransaction({ uowId, heldMs: Math.round(heldMs), committed })
        } catch {
          // gözlem kancası işi bozamaz
        }
      }
    }
    for (const callback of afterCommit) {
      try {
        await callback()
      } catch (error) {
        this.#onAfterCommitError(error)
      }
    }
    return result
  }

  async #runReadOnly<T>(fn: (uow: UnitOfWork) => Promise<T> | T): Promise<T> {
    const trx = await this.#db.beginRead()
    const uow = new UnitOfWork(this.#ids.next(), new LucidConnection(trx, true), true)
    try {
      const result = await this.#withUow(uow, () => fn(uow))
      await trx.commit()
      uow.markCommitted()
      return result
    } catch (error) {
      await rollbackQuietly(trx)
      uow.markRolledBack()
      throw mapIfDriverError(this.#db, error)
    }
  }

  async #flushOutbox(uow: UnitOfWork): Promise<number> {
    if (uow.pendingEvents.length === 0) return 0
    const state = this.#context.current()
    const occurredAt = this.#context.now().toISOString()
    const correlationId = state?.correlationId ?? this.#ids.next()
    for (const event of uow.pendingEvents) {
      const match = EVENT_NAME.exec(event.name)
      if (!match) throw new InfrastructureError(`Geçersiz olay adı "${event.name}" (<modül>.<olay>.v<n> bekleniyor).`)
      const id = this.#ids.next()
      const aggregateId = event.aggregateId ?? id
      const { next } = (await uow.connection.get<{ next: number }>(
        'SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM core_outbox WHERE aggregate_id = ?',
        [aggregateId]
      ))!
      await uow.connection.run(
        `INSERT INTO core_outbox (id, event_name, event_type, event_version, payload, company_id, actor_id,
           correlation_id, causation_id, aggregate_id, seq, occurred_at, available_at, status, attempts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0)`,
        [
          id,
          event.name,
          match[1]!,
          Number(match[2]),
          JSON.stringify(event.payload ?? null),
          event.companyId === undefined ? (state?.companyId ?? null) : event.companyId,
          state?.principal?.onBehalfOf ?? state?.principal?.id ?? null,
          correlationId,
          event.causationId ?? null,
          aggregateId,
          next,
          occurredAt,
          occurredAt,
        ]
      )
    }
    return uow.pendingEvents.length
  }

  #withUow<T>(uow: UnitOfWork, fn: () => Promise<T> | T): Promise<T> {
    return Promise.resolve(
      this.#context.current() ? this.#context.fork({ uow }, fn) : this.#context.run({ uow }, fn)
    )
  }
}

/** Hata sonrası geri alma; transaction zaten kapanmışsa (SQLite bazı hatalarda kendisi geri alır) sessizce geçer. */
async function rollbackQuietly(trx: { isCompleted: boolean; rollback(): Promise<void> }): Promise<void> {
  if (trx.isCompleted) return
  try {
    await trx.rollback()
  } catch {
    // ikinci ROLLBACK hatası yutulur
  }
}

/** Sürücü hatalarını eşler; Atlas hatalarını (domain vb.) olduğu gibi bırakır. */
function mapIfDriverError(db: SqliteDatabaseManager, error: unknown): unknown {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return typeof code === 'string' && code.startsWith('SQLITE_') ? db.dialect.mapError(error) : error
}
