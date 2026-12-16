import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { InfrastructureError } from '@atlas/kernel'
import { AsyncMutex } from './async-mutex.ts'
import { BetterSqliteConnection, type SqlConnection } from './connection.ts'
import { sqliteDialect, type Dialect } from './dialect.ts'

export interface SqliteOptions {
  /** Veritabanı dosyası (örn. var/atlas.db). ':memory:' yalnızca testler içindir (WAL yok, okuyucular yazarı paylaşır). */
  filename: string
  /** Okuma bağlantısı havuz boyutu. */
  readers?: number
  busyTimeoutMs?: number
  synchronous?: 'OFF' | 'NORMAL' | 'FULL' | 'EXTRA'
}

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

/**
 * DB Manager (PDF 3.5, 7.2): bağlantı yaşam döngüsü, PRAGMA ayarları, tek
 * serileştirilmiş yazma bağlantısı, ayrı okuma havuzu ve sağlık kontrolü.
 */
export class SqliteDatabaseManager {
  readonly dialect: Dialect = sqliteDialect
  readonly writeLock = new AsyncMutex()
  readonly #options: Required<SqliteOptions>
  #writer: BetterSqliteConnection | undefined
  #readers: BetterSqliteConnection[] = []
  #idleReaders: BetterSqliteConnection[] = []
  readonly #readerWaiters: Array<(connection: BetterSqliteConnection) => void> = []
  #readerCursor = 0

  constructor(options: SqliteOptions) {
    this.#options = {
      readers: 2,
      busyTimeoutMs: 5000,
      synchronous: 'NORMAL',
      ...options,
    }
  }

  get isOpen(): boolean {
    return this.#writer !== undefined
  }

  get inMemory(): boolean {
    return this.#options.filename === ':memory:'
  }

  open(): void {
    if (this.#writer) return
    try {
      const writer = new Database(this.#options.filename)
      this.#applyPragmas(writer, false)
      this.#writer = new BetterSqliteConnection(writer)
      if (this.inMemory) {
        this.#readers = [this.#writer]
      } else {
        for (let i = 0; i < Math.max(1, this.#options.readers); i++) {
          const reader = new Database(this.#options.filename, { readonly: true, fileMustExist: true })
          this.#applyPragmas(reader, true)
          this.#readers.push(new BetterSqliteConnection(reader))
        }
      }
      this.#idleReaders = [...this.#readers]
      this.#restrictFilePermissions()
    } catch (error) {
      this.close()
      throw new InfrastructureError(`SQLite açılamadı: ${(error as Error).message}`, { cause: error })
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

  /**
   * Tutarlı yedek (PDF 5.4, 8: VACUUM INTO). Yazma kilidi altında alınır;
   * WAL dosyaları elle kopyalanmaz. Hedef dosya önceden var olmamalı.
   */
  async backup(targetPath: string): Promise<string> {
    if (this.inMemory) throw new InfrastructureError('Bellek içi veritabanının yedeği alınamaz.')
    if (existsSync(targetPath)) throw new InfrastructureError(`Yedek hedefi zaten var: ${targetPath}`)
    mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 })
    const release = await this.writeLock.acquire()
    try {
      this.writer.run('VACUUM INTO ?', [targetPath])
    } catch (error) {
      throw new InfrastructureError(`Yedek alınamadı: ${(error as Error).message}`, { cause: error })
    } finally {
      release()
    }
    if (process.platform !== 'win32') chmodSync(targetPath, 0o600)
    return targetPath
  }

  get filename(): string {
    return this.#options.filename
  }

  /** Yazma bağlantısı. Yalnızca writeLock tutulurken kullanılmalıdır (UoW bunu garanti eder). */
  get writer(): SqlConnection {
    if (!this.#writer) throw new InfrastructureError('Veritabanı açık değil.')
    return this.#writer
  }

  /** Tek ifadelik okumalar için bir okuyucu (round-robin). */
  reader(): SqlConnection {
    if (this.#readers.length === 0) throw new InfrastructureError('Veritabanı açık değil.')
    const connection = this.#readers[this.#readerCursor % this.#readers.length]!
    this.#readerCursor++
    return connection
  }

  /** Çok ifadeli tutarlı okuma için bir okuyucuyu özel olarak kiralar. */
  async acquireReader(): Promise<{ connection: SqlConnection; release: () => void }> {
    if (this.#readers.length === 0) throw new InfrastructureError('Veritabanı açık değil.')
    if (this.inMemory) {
      // :memory: modunda okuyucu = yazar; tutarlılık için yazma kilidini paylaşır.
      const release = await this.writeLock.acquire()
      return { connection: this.#writer!, release }
    }
    const connection =
      this.#idleReaders.pop() ??
      (await new Promise<BetterSqliteConnection>((resolve) => this.#readerWaiters.push(resolve)))
    let released = false
    return {
      connection,
      release: () => {
        if (released) return
        released = true
        const waiter = this.#readerWaiters.shift()
        if (waiter) waiter(connection)
        else this.#idleReaders.push(connection)
      },
    }
  }

  health(): DatabaseHealth {
    const metrics = this.writeLock.metrics
    const base = {
      dialect: this.dialect.capabilities.name,
      writeQueueDepth: metrics.queueDepth,
      writeAvgWaitMs: metrics.avgWaitMs,
      writeMaxWaitMs: metrics.maxWaitMs,
    }
    try {
      const raw = this.#writer?.raw
      if (!raw) throw new Error('bağlantı kapalı')
      const journalMode = String(raw.pragma('journal_mode', { simple: true }))
      const foreignKeys = Number(raw.pragma('foreign_keys', { simple: true })) === 1
      const sqliteVersion = String((raw.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v)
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

  close(): void {
    for (const connection of new Set([...this.#readers, ...(this.#writer ? [this.#writer] : [])])) {
      try {
        connection.raw.close()
      } catch {
        // kapanışta yut
      }
    }
    this.#readers = []
    this.#idleReaders = []
    this.#writer = undefined
  }

  #applyPragmas(db: Database.Database, readOnly: boolean): void {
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
