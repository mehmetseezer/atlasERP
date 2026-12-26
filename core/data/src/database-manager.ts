import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type BetterSqlite3 from 'better-sqlite3'
import { Database } from '@adonisjs/lucid/database'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { Emitter } from '@adonisjs/core/events'
import { Logger as AdonisLogger } from '@adonisjs/core/logger'
import { InfrastructureError } from '@atlas/kernel'
import { AsyncMutex } from './async-mutex.ts'
import { LucidConnection, type SqlConnection } from './connection.ts'
import { sqliteDialect, type Dialect } from './dialect.ts'
import { ReadThread } from './read-thread.ts'

export interface SqliteOptions {
  /** Veritabanı dosyası (örn. var/atlas.db). ':memory:' yalnızca testler içindir (WAL yok, okuyucular yazarı paylaşır). */
  filename: string
  /** Okuma bağlantısı havuz boyutu. */
  readers?: number
  busyTimeoutMs?: number
  /** Okumalar ayrı iş parçacıklarında çalışır; ağır sorgu süreci durdurmaz (ADR-0056). Bellek içi veritabanında geçersizdir. */
  readThreads?: boolean
  /**
   * Yazma kilidini bekleme üst sınırı (ms). Aşılırsa LockTimeoutError (503);
   * takılan bir transaction diğer yazmaları süresiz bekletemez. 0 = sınırsız.
   */
  writeLockTimeoutMs?: number
  synchronous?: 'OFF' | 'NORMAL' | 'FULL' | 'EXTRA'
}

export const DEFAULT_WRITE_LOCK_TIMEOUT_MS = 10_000

/** PDF 6.5: UPDATE … RETURNING için SQLite 3.35 veya üstü; başlangıçta doğrulanır. */
export const MIN_SQLITE_VERSION: readonly [number, number] = [3, 35]

export function isSqliteVersionAtLeast(version: string, min: readonly [number, number]): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major > min[0] || (major === min[0] && minor >= min[1])
}

export interface DatabaseHealth {
  readonly ok: boolean
  readonly dialect: string
  readonly journalMode: string
  readonly foreignKeys: boolean
  /** SQLite sürümü; outbox claim için UPDATE … RETURNING ≥ 3.35 gerekir (PDF 6.5). */
  readonly sqliteVersion?: string
  readonly writeQueueDepth: number
  readonly writeAvgWaitMs: number
  readonly writeMaxWaitMs: number
  readonly error?: string
}

export const WRITE_CONNECTION = 'atlas'
export const READ_CONNECTION = 'atlas_read'

const isBusy = (error: unknown) => String((error as { code?: unknown }).code ?? '').startsWith('SQLITE_BUSY')

/**
 * Yazma kilidini başka süreç (ayrı worker) tutuyorsa SQLite'ın kendi beklemesi bütün süreci durdurur. Bu yüzden kilit
 * beklemeden denenir ve busy_timeout dolana kadar aralarda diğer isteklere yer verilir.
 */
async function beginImmediate(conn: BetterSqlite3.Database): Promise<void> {
  const timeoutMs = Number(conn.pragma('busy_timeout', { simple: true }))
  const deadline = Date.now() + timeoutMs
  for (let waitMs = 1; ; waitMs = Math.min(25, waitMs * 2)) {
    conn.pragma('busy_timeout = 0')
    try {
      conn.exec('BEGIN IMMEDIATE')
      return
    } catch (error) {
      if (!isBusy(error) || Date.now() >= deadline) throw error
    } finally {
      conn.pragma(`busy_timeout = ${timeoutMs}`)
    }
    await sleep(waitMs)
  }
}

interface KnexQuery {
  sql: string
  bindings?: unknown[]
  response?: unknown
  context?: unknown
}

interface KnexClient {
  connectionSettings: { filename: string; options?: { readThread?: { busyTimeoutMs: number } } }
  acquireRawConnection(): Promise<unknown>
  transaction(container: unknown, config: unknown, outerTx: unknown): unknown
  _query(connection: unknown, query: KnexQuery): Promise<KnexQuery>
  _formatBindings(bindings: unknown[] | undefined): unknown[]
}

/**
 * Knex'in better-sqlite3 istemcisi tek noktada genişletilir:
 * - PDF 7.2: yazma transaction'ı BEGIN IMMEDIATE ile açılır (okuma→yazma yükseltmesinden doğan kilitlenmeyi önler);
 *   salt-okunur bağlantıda BEGIN kalır.
 * - `readThread` ayarlı bağlantının sorguları ayrı iş parçacığında çalışır.
 */
let clientPatched = false
function patchKnexClient(): void {
  if (clientPatched) return
  const require = createRequire(import.meta.url)
  const lucidRequire = createRequire(require.resolve('@adonisjs/lucid/database'))
  const client = (lucidRequire('knex/lib/dialects/better-sqlite3/index.js') as { prototype: KnexClient }).prototype
  const Transaction = lucidRequire('knex/lib/dialects/sqlite3/execution/sqlite-transaction.js') as new (
    ...args: unknown[]
  ) => { query(conn: unknown, sql: string): unknown }
  class ImmediateTransaction extends Transaction {
    begin(conn: BetterSqlite3.Database | ReadThread) {
      return conn instanceof ReadThread || conn.readonly ? this.query(conn, 'BEGIN;') : beginImmediate(conn)
    }
  }
  client.transaction = function (container, config, outerTx) {
    return new ImmediateTransaction(this, container, config, outerTx)
  }
  const { acquireRawConnection, _query } = client
  client.acquireRawConnection = function () {
    const { filename, options } = this.connectionSettings
    return options?.readThread ? ReadThread.open({ filename, ...options.readThread }) : acquireRawConnection.call(this)
  }
  client._query = async function (connection, query) {
    if (!(connection instanceof ReadThread)) return _query.call(this, connection, query)
    const reply = await connection.query(query.sql, this._formatBindings(query.bindings))
    query.response = reply.rows ?? { changes: reply.changes, lastInsertRowid: reply.lastInsertRowid }
    if (!reply.rows) query.context = { lastID: reply.lastInsertRowid, changes: reply.changes }
    return query
  }
  clientPatched = true
}

/**
 * DB Manager (PDF 3.5, 7.2; ADR-0001: Lucid + better-sqlite3): bağlantı
 * yaşam döngüsü, PRAGMA ayarları, tek serileştirilmiş yazma bağlantısı, ayrı
 * okuma havuzu, sağlık kontrolü ve yedek. Lucid `Database` örneği modeller ve
 * query builder için `lucid` üzerinden açılır.
 */
export class SqliteDatabaseManager {
  readonly dialect: Dialect = sqliteDialect
  readonly writeLock = new AsyncMutex()

  /** Yazma kilidini yapılandırılmış zaman aşımıyla alır. */
  acquireWriteLock(): Promise<() => void> {
    return this.writeLock.acquire({ timeoutMs: this.#options.writeLockTimeoutMs })
  }
  readonly #options: Required<SqliteOptions>
  #lucid: Database | undefined
  #writer: LucidConnection | undefined
  #reader: LucidConnection | undefined

  constructor(options: SqliteOptions) {
    this.#options = {
      readers: 2,
      busyTimeoutMs: 5000,
      readThreads: false,
      writeLockTimeoutMs: DEFAULT_WRITE_LOCK_TIMEOUT_MS,
      synchronous: 'NORMAL',
      ...options,
    }
  }

  get isOpen(): boolean {
    return this.#lucid !== undefined
  }

  get inMemory(): boolean {
    return this.#options.filename === ':memory:'
  }

  get filename(): string {
    return this.#options.filename
  }

  /** Lucid veritabanı (model adapter'ı ve query builder için). */
  get lucid(): Database {
    if (!this.#lucid) throw new InfrastructureError('Veritabanı açık değil.')
    return this.#lucid
  }

  async open(): Promise<void> {
    if (this.#lucid) return
    patchKnexClient()
    const { filename } = this.#options
    const pragmas = (readOnly: boolean) => (conn: BetterSqlite3.Database, done: (err: Error | null, conn: unknown) => void) => {
      try {
        this.#applyPragmas(conn, readOnly)
        done(null, conn)
      } catch (error) {
        done(error as Error, conn)
      }
    }
    const base = { client: 'better-sqlite3' as const, useNullAsDefault: true, debug: false }
    const connections: Record<string, unknown> = {
      // Tek yazar (PDF 7.2): havuz 1 bağlantı, ayrıca writeLock ile serileştirilir
      [WRITE_CONNECTION]: { ...base, connection: { filename }, pool: { min: 1, max: 1, afterCreate: pragmas(false) } },
    }
    if (!this.inMemory) {
      connections[READ_CONNECTION] = {
        ...base,
        connection: {
          filename,
          options: this.#options.readThreads ? { readThread: { busyTimeoutMs: this.#options.busyTimeoutMs } } : { readonly: true },
        },
        // İş parçacığı PRAGMA'larını kendisi ayarlar
        pool: { min: 0, max: Math.max(1, this.#options.readers), ...(this.#options.readThreads ? {} : { afterCreate: pragmas(true) }) },
      }
    }
    const logger = new AdonisLogger({ enabled: false, name: 'lucid' })
    const emitter = new Emitter({} as never)
    try {
      const lucid = new Database({ connection: WRITE_CONNECTION, connections } as never, logger, emitter)
      this.#lucid = lucid
      this.#writer = new LucidConnection(lucid.connection(WRITE_CONNECTION), false)
      this.#reader = this.inMemory ? this.#writer : new LucidConnection(lucid.connection(READ_CONNECTION), true)
      await this.#writer.get('SELECT 1 AS ok')
      if (!this.inMemory) await this.#reader.get('SELECT 1 AS ok')
      this.#restrictFilePermissions()
    } catch (error) {
      await this.close()
      throw new InfrastructureError(`SQLite açılamadı: ${(error as Error).message}`, { cause: error })
    }
  }

  /** Yazma bağlantısı (transaction dışı). Yalnızca writeLock tutulurken kullanılmalıdır. */
  get writer(): SqlConnection {
    if (!this.#writer) throw new InfrastructureError('Veritabanı açık değil.')
    return this.#writer
  }

  /** Transaction dışı okumalar için okuma havuzu. */
  reader(): SqlConnection {
    if (!this.#reader) throw new InfrastructureError('Veritabanı açık değil.')
    return this.#reader
  }

  /** Yazma transaction'ı (BEGIN IMMEDIATE). Çağıran writeLock'u tutmalıdır. */
  beginWrite(): Promise<TransactionClientContract> {
    return this.lucid.connection(WRITE_CONNECTION).transaction()
  }

  /** Tutarlı okuma için salt-okunur transaction (okuma havuzunda). */
  beginRead(): Promise<TransactionClientContract> {
    return this.lucid.connection(this.inMemory ? WRITE_CONNECTION : READ_CONNECTION).transaction()
  }

  async health(): Promise<DatabaseHealth> {
    const metrics = this.writeLock.metrics
    const base = {
      dialect: this.dialect.capabilities.name,
      writeQueueDepth: metrics.queueDepth,
      writeAvgWaitMs: metrics.avgWaitMs,
      writeMaxWaitMs: metrics.maxWaitMs,
    }
    try {
      const reader = this.reader()
      const journalMode = String((await reader.get<{ journal_mode: string }>('PRAGMA journal_mode'))?.journal_mode)
      const foreignKeys = Number((await reader.get<{ foreign_keys: number }>('PRAGMA foreign_keys'))?.foreign_keys) === 1
      const sqliteVersion = String((await reader.get<{ v: string }>('SELECT sqlite_version() AS v'))?.v)
      const expectedJournal = this.inMemory ? 'memory' : 'wal'
      const versionOk = isSqliteVersionAtLeast(sqliteVersion, MIN_SQLITE_VERSION)
      return {
        ...base,
        ok: foreignKeys && journalMode === expectedJournal && versionOk,
        journalMode,
        foreignKeys,
        sqliteVersion,
        ...(versionOk ? {} : { error: `SQLite ${sqliteVersion} < ${MIN_SQLITE_VERSION.join('.')} (UPDATE … RETURNING gerekli)` }),
      }
    } catch (error) {
      return { ...base, ok: false, journalMode: 'unknown', foreignKeys: false, error: (error as Error).message }
    }
  }

  /**
   * Tutarlı yedek (PDF 5.4, 8: VACUUM INTO). Okuma bağlantısında alınır: yedek sürerken yazmalar beklemez.
   * WAL dosyaları elle kopyalanmaz. Hedef dosya önceden var olmamalı.
   */
  async backup(targetPath: string): Promise<string> {
    if (this.inMemory) throw new InfrastructureError('Bellek içi veritabanının yedeği alınamaz.')
    if (existsSync(targetPath)) throw new InfrastructureError(`Yedek hedefi zaten var: ${targetPath}`)
    mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 })
    try {
      await this.reader().run('VACUUM INTO ?', [targetPath])
    } catch (error) {
      throw new InfrastructureError(`Yedek alınamadı: ${(error as Error).message}`, { cause: error })
    }
    if (process.platform !== 'win32') chmodSync(targetPath, 0o600)
    return targetPath
  }

  async close(): Promise<void> {
    const lucid = this.#lucid
    this.#lucid = undefined
    this.#writer = undefined
    this.#reader = undefined
    if (lucid) {
      try {
        await lucid.manager.closeAll()
      } catch {
        // kapanışta yut
      }
    }
  }

  /**
   * PDF 8 (SQLite dosyası): veritabanı ve WAL dosyaları yalnızca sahibince
   * okunup yazılabilir (600). Windows'ta POSIX izinleri olmadığı için atlanır.
   */
  #restrictFilePermissions(): void {
    if (this.inMemory || process.platform === 'win32') return
    for (const suffix of ['', '-wal', '-shm']) {
      const path = this.#options.filename + suffix
      if (existsSync(path)) chmodSync(path, 0o600)
    }
  }

  #applyPragmas(db: BetterSqlite3.Database, readOnly: boolean): void {
    db.pragma(`busy_timeout = ${Math.trunc(this.#options.busyTimeoutMs)}`)
    db.pragma('foreign_keys = ON')
    if (!readOnly) {
      if (!this.inMemory) {
        const mode = String(db.pragma('journal_mode = WAL', { simple: true }))
        if (mode !== 'wal') throw new Error(`WAL etkinleştirilemedi (journal_mode=${mode})`)
      }
      db.pragma(`synchronous = ${this.#options.synchronous}`)
    }
    if (Number(db.pragma('foreign_keys', { simple: true })) !== 1) {
      throw new Error('foreign_keys etkinleştirilemedi')
    }
  }
}
