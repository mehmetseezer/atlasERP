import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import type BetterSqlite3 from 'better-sqlite3'
import { Database } from '@adonisjs/lucid/database'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { Emitter } from '@adonisjs/core/events'
import { Logger as AdonisLogger } from '@adonisjs/core/logger'
import { InfrastructureError } from '@atlas/kernel'
import { AsyncMutex } from './async-mutex.ts'
import { LucidConnection, type SqlConnection } from './connection.ts'
import { sqliteDialect, type Dialect } from './dialect.ts'

export interface SqliteOptions {
  /** Veritabanı dosyası (örn. var/atlas.db). ':memory:' yalnızca testler içindir (WAL yok, okuyucular yazarı paylaşır). */
  filename: string
  /** Okuma bağlantısı havuz boyutu. */
  readers?: number
  busyTimeoutMs?: number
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

/**
 * PDF 7.2: yazma transaction'ı BEGIN IMMEDIATE ile açılır (okuma→yazma
 * yükseltmesinden doğan kilitlenmeyi önler). Knex'in SQLite transaction'ı
 * düz BEGIN kullandığı için better-sqlite3 istemcisinin transaction sınıfı
 * burada, tek noktada genişletilir. Salt-okunur bağlantıda BEGIN kalır.
 */
let immediatePatched = false
function patchImmediateTransactions(): void {
  if (immediatePatched) return
  const require = createRequire(import.meta.url)
  const lucidRequire = createRequire(require.resolve('@adonisjs/lucid/database'))
  const Client = lucidRequire('knex/lib/dialects/better-sqlite3/index.js')
  const Transaction = lucidRequire('knex/lib/dialects/sqlite3/execution/sqlite-transaction.js') as new (
    ...args: unknown[]
  ) => { query(conn: BetterSqlite3.Database, sql: string): unknown }
  class ImmediateTransaction extends Transaction {
    begin(conn: BetterSqlite3.Database) {
      return this.query(conn, conn.readonly ? 'BEGIN;' : 'BEGIN IMMEDIATE;')
    }
  }
  Client.prototype.transaction = function (container: unknown, config: unknown, outerTx: unknown) {
    return new ImmediateTransaction(this, container, config, outerTx)
  }
  immediatePatched = true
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
    patchImmediateTransactions()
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
        connection: { filename, options: { readonly: true } },
        pool: { min: 0, max: Math.max(1, this.#options.readers), afterCreate: pragmas(true) },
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
   * Tutarlı yedek (PDF 5.4, 8: VACUUM INTO). Yazma kilidi altında alınır;
   * WAL dosyaları elle kopyalanmaz. Hedef dosya önceden var olmamalı.
   */
  async backup(targetPath: string): Promise<string> {
    if (this.inMemory) throw new InfrastructureError('Bellek içi veritabanının yedeği alınamaz.')
    if (existsSync(targetPath)) throw new InfrastructureError(`Yedek hedefi zaten var: ${targetPath}`)
    mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 })
    const release = await this.acquireWriteLock()
    try {
      await this.writer.run('VACUUM INTO ?', [targetPath])
    } catch (error) {
      throw new InfrastructureError(`Yedek alınamadı: ${(error as Error).message}`, { cause: error })
    } finally {
      release()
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
