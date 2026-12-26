import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs'
import { chmod, copyFile, link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { InfrastructureError, ValidationError } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import { restoreDatabase, type RestoreResult, type SqliteDatabaseManager } from '@atlas/core-data'
import { defineJob, type JobDefinition } from '@atlas/sdk'
import { nextCronRun, parseCron } from './cron.ts'
import type { JobQueue } from './jobs.ts'
import { STORAGE_KEY } from './storage.ts'

export const BackupJob = defineJob<void>('core.backup')

const DATABASE = 'atlas.db'
const FILES = 'files'
const MANIFEST = 'manifest.json'
const PARTIAL = '.partial'
const HOUR_MS = 60 * 60_000
/** Zamanı gelen yedek bu kadar gecikirse sağlık durumu uyarır. */
const GRACE_MS = 6 * HOUR_MS

export type BackupKind = 'auto' | 'manual'

export interface BackupInfo {
  readonly path: string
  readonly kind: BackupKind
  readonly createdAt: string
  readonly files: number
  /** Veritabanında kaydı olan ama depoda bulunamayan dosyalar */
  readonly missing: readonly string[]
}

export interface BackupServiceOptions {
  readonly database: SqliteDatabaseManager
  readonly context: ExecutionContext
  readonly logger: Logger
  readonly queue: JobQueue
  /** Yedeklerin yazıldığı dizin; başka bir disk olabilir. */
  readonly directory: string
  /** Yüklenen dosyaların kökü (LocalBlobStore). */
  readonly storageDir: string
  /** Boşsa otomatik yedek alınmaz. */
  readonly cron?: string
  /** Saklanan otomatik yedek sayısı; elle alınanlar silinmez. */
  readonly keep: number
}

/**
 * Tam yedek (ADR-0055): bir dizinde veritabanının tutarlı kopyası ve yüklenen dosyalar. Dosya içeriği hiç değişmediği için
 * bir önceki yedekte olan dosya kopyalanmaz, sabit bağla (hard link) paylaşılır; her yedek yine de tek başına tamdır.
 */
export class BackupService {
  readonly #o: BackupServiceOptions
  readonly #logger: Logger

  constructor(options: BackupServiceOptions) {
    this.#o = options
    this.#logger = options.logger.child({ component: 'backup' })
    options.queue.register('core', {
      job: BackupJob as JobDefinition<unknown>,
      maxAttempts: 3,
      timeoutMs: 2 * HOUR_MS,
      handle: async () => {
        await this.create('auto')
        await this.prune()
      },
    })
    if (options.cron) options.queue.schedule('core', { name: BackupJob.name, job: BackupJob, cron: options.cron, perCompany: false })
  }

  async create(kind: BackupKind): Promise<BackupInfo> {
    const { database, directory } = this.#o
    const now = this.#o.context.now()
    const target = join(directory, `atlas-${kind}-${now.toISOString().replace(/[:.]/g, '-')}`)
    if (existsSync(target)) throw new InfrastructureError(`Yedek hedefi zaten var: ${target}`)
    const previous = (await this.list())[0]
    await this.#removeStale(now)
    const partial = `${target}${PARTIAL}`
    try {
      await mkdir(join(partial, FILES), { recursive: true, mode: 0o700 })
      await database.backup(join(partial, DATABASE))
      // Dosya kaydından önce yazılır ve silinmez: yedekteki her kaydın içeriği bu listededir.
      const rows = await database.reader().all<{ storage_key: string; size: number }>('SELECT storage_key, size FROM core_files')
      const missing: string[] = []
      for (const row of rows) if (!(await this.#copy(row.storage_key, row.size, partial, previous?.path))) missing.push(row.storage_key)
      const info = { kind, createdAt: now.toISOString(), files: rows.length - missing.length, missing }
      await writeFile(join(partial, MANIFEST), JSON.stringify(info, null, 2), { mode: 0o600 })
      await rename(partial, target)
      if (missing.length) this.#logger.error('yedekte eksik dosya var: kaydı olan dosya depoda bulunamadı', { alert: 'backup.missing-files', count: missing.length })
      this.#logger.info('yedek alındı', { path: target, files: info.files })
      return { ...info, path: target }
    } catch (error) {
      await rm(partial, { recursive: true, force: true })
      throw error
    }
  }

  /** Tamamlanmış yedekler, en yenisi önce. */
  async list(): Promise<BackupInfo[]> {
    const found: BackupInfo[] = []
    for (const name of await this.#entries()) {
      if (!/^atlas-(?:auto|manual)-[^.]+$/.test(name)) continue
      const path = join(this.#o.directory, name)
      try {
        found.push({ ...(JSON.parse(await readFile(join(path, MANIFEST), 'utf8')) as Omit<BackupInfo, 'path'>), path })
      } catch {
        this.#logger.warn('yedek dizini okunamadı', { path })
      }
    }
    return found.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  }

  /** En yeni `keep` otomatik yedeği bırakır. */
  async prune(): Promise<number> {
    const old = (await this.list()).filter((b) => b.kind === 'auto').slice(this.#o.keep)
    for (const { path } of old) await rm(path, { recursive: true, force: true })
    return old.length
  }

  async health(): Promise<{ status: 'ok' | 'degraded'; details: Record<string, unknown> }> {
    const last = (await this.list())[0]
    const details = { schedule: this.#o.cron ?? 'kapalı', last: last?.createdAt ?? null, missingFiles: last?.missing.length ?? 0 }
    // Hiç yedek yoksa yeni kurulumdur; alınamayan yedek "jobs" denetiminde görünür.
    const due = this.#o.cron && last ? nextCronRun(parseCron(this.#o.cron), new Date(last.createdAt)) : undefined
    const late = due !== undefined && this.#o.context.now().getTime() > due.getTime() + GRACE_MS
    return { status: late || details.missingFiles > 0 ? 'degraded' : 'ok', details }
  }

  async #copy(key: string, size: number, target: string, previous: string | undefined): Promise<boolean> {
    if (!STORAGE_KEY.test(key)) return false
    const to = join(target, FILES, key)
    await mkdir(dirname(to), { recursive: true, mode: 0o700 })
    if (previous) {
      const from = join(previous, FILES, key)
      try {
        if ((await stat(from)).size === size) {
          await link(from, to)
          return true
        }
      } catch {
        // Önceki yedekte yok ya da dosya sistemi sabit bağı desteklemiyor: kopyalanır
      }
    }
    try {
      await copyFile(join(this.#o.storageDir, key), to, constants.COPYFILE_FICLONE)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
    if (process.platform !== 'win32') await chmod(to, 0o600)
    return true
  }

  /** Yarıda kesilen (süreç kapanması) yedeklerin artıkları */
  async #removeStale(now: Date): Promise<void> {
    for (const name of await this.#entries()) {
      if (!name.startsWith('atlas-') || !name.endsWith(PARTIAL)) continue
      const path = join(this.#o.directory, name)
      if (now.getTime() - (await stat(path)).mtimeMs > 24 * HOUR_MS) await rm(path, { recursive: true, force: true })
    }
  }

  async #entries(): Promise<string[]> {
    try {
      return await readdir(this.#o.directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
}

export interface RestoreBackupOptions {
  /** Yedek dizini ya da yalnızca veritabanı içeren `.db` dosyası (güncelleme öncesi yedek). */
  readonly source: string
  readonly targetFile: string
  readonly storageDir: string
  readonly safetyBackupDir: string
  readonly now: Date
}

/**
 * Uygulama durmuşken geri yükler. Depodaki dosyalar silinmez, yalnızca eksik ya da boyutu farklı olanlar yedekten gelir;
 * böylece geri yüklemeden vazgeçilirse güvenlik yedeğindeki kayıtların dosyaları da yerindedir.
 */
export function restoreBackup(options: RestoreBackupOptions): RestoreResult & { readonly files: number } {
  const { source, storageDir, ...database } = options
  const isDirectory = existsSync(source) && statSync(source).isDirectory()
  if (!isDirectory) return { ...restoreDatabase({ ...database, backupFile: source }), files: 0 }
  if (!existsSync(join(source, MANIFEST))) throw new ValidationError(`Tamamlanmış bir yedek dizini değil: ${source}`)
  const restored = restoreDatabase({ ...database, backupFile: join(source, DATABASE) })
  let files = 0
  const root = join(source, FILES)
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const from = join(entry.parentPath, entry.name)
    const to = join(storageDir, from.slice(root.length + sep.length))
    if (existsSync(to) && statSync(to).size === statSync(from).size) continue
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
    const temp = `${to}.tmp-${process.pid}`
    copyFileSync(from, temp)
    renameSync(temp, to)
    files++
  }
  return { ...restored, files }
}
