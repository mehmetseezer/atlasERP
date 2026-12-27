import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs'
import { chmod, copyFile, link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { InfrastructureError, ValidationError, __ } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import { restoreDatabase, type RestoreResult, type SqliteDatabaseManager, type TransactionManager } from '@atlas/core-data'
import type { AuditService } from '@atlas/core-security'
import { defineJob, type JobDefinition } from '@atlas/sdk'
import { nextCronRun, parseCron } from './cron.ts'
import type { JobQueue, LiveSchedule } from './jobs.ts'
import type { ParameterStore } from './parameters.ts'
import { STORAGE_KEY } from './storage.ts'

export const BackupJob = defineJob<void>('core.backup')
const ManualBackupJob = defineJob<void>('core.backup-manual')
const SETTINGS = 'core.backup'
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

/** Yöneticinin ekrandan belirlediği otomatik yedek; saat İstanbul saatidir, günler 0 = Pazar. */
export interface BackupSchedule {
  readonly enabled: boolean
  readonly days: readonly number[]
  readonly time: string
  /** Saklanan otomatik yedek sayısı; elle alınanlar silinmez. */
  readonly keep: number
}
type StoredSchedule = BackupSchedule & { readonly since?: string }

const DEFAULT_SCHEDULE: BackupSchedule = { enabled: true, days: [0, 1, 2, 3, 4, 5, 6], time: '02:00', keep: 14 }

function cronOf(s: BackupSchedule): string {
  const [hour, minute] = s.time.split(':').map(Number)
  return `${minute} ${hour} * * ${s.days.length === 7 ? '*' : s.days.join(',')}`
}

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
  /** Veritabanı ve dosyaların toplamı */
  readonly bytes: number
  /** Veritabanında kaydı olan ama depoda bulunamayan dosyalar */
  readonly missing: readonly string[]
}

export interface BackupServiceOptions {
  readonly database: SqliteDatabaseManager
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly logger: Logger
  readonly queue: JobQueue
  /** Yedeklerin yazıldığı dizin; başka bir disk olabilir. */
  readonly directory: string
  /** Yüklenen dosyaların kökü (LocalBlobStore). */
  readonly storageDir: string
  readonly parameters: ParameterStore
  readonly audit: AuditService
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
    options.parameters.define('core', {
      key: SETTINGS,
      type: 'json',
      label: 'Otomatik yedek',
      perCompany: false,
      defaults: [{ from: '2000-01-01', value: DEFAULT_SCHEDULE }],
    })
    const register = (job: JobDefinition<void>, handle: () => Promise<unknown>) =>
      options.queue.register('core', { job: job as JobDefinition<unknown>, maxAttempts: 3, timeoutMs: 2 * HOUR_MS, handle: async () => void (await handle()) })
    register(BackupJob, async () => {
      await this.create('auto')
      await this.prune()
    })
    register(ManualBackupJob, () => this.create('manual'))
    // Zamanlayıcı ayarı her turda okur: ekrandaki değişiklik worker yeniden başlamadan geçerli olur
    options.queue.schedule('core', { name: BackupJob.name, job: BackupJob, cron: cronOf(DEFAULT_SCHEDULE), perCompany: false }, () => this.#live())
  }

  get directory(): string {
    return this.#o.directory
  }

  async schedule(): Promise<BackupSchedule> {
    const { enabled, days, time, keep } = await this.#stored()
    return { enabled, days, time, keep }
  }

  async configure(input: BackupSchedule): Promise<void> {
    const issues: Array<{ path: string; message: string }> = []
    const days = [...new Set(input.days)].sort()
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) issues.push({ path: 'days', message: __('geçersiz gün') })
    else if (input.enabled && days.length === 0) issues.push({ path: 'days', message: __('en az bir gün seçin') })
    if (!TIME.test(input.time)) issues.push({ path: 'time', message: __('SS:DD biçiminde olmalı') })
    if (!Number.isInteger(input.keep) || input.keep < 1 || input.keep > 1000) issues.push({ path: 'keep', message: __('1 ile 1000 arasında tam sayı olmalı') })
    if (issues.length) throw new ValidationError(__('Yedekleme ayarları geçersiz.'), issues)
    const { parameters, tx, audit, context } = this.#o
    await tx.transaction(async () => {
      const { since, ...before } = await this.#stored()
      // Kapalıyken gün seçilmemişse önceki günler korunur; yeniden açınca boş kalmaz
      const next: BackupSchedule = { enabled: input.enabled, days: days.length ? days : before.days, time: input.time, keep: input.keep }
      const moved = next.enabled !== before.enabled || cronOf(next) !== cronOf(before)
      const now = context.now()
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(now)
      const changedAt = moved ? now.toISOString() : since
      await parameters.set(SETTINGS, today, { ...next, ...(changedAt ? { since: changedAt } : {}) }, { companyId: '' })
      await audit.record({ action: 'backup.configure', outcome: 'success', resourceType: 'backup', changes: { schedule: { before, after: next } } })
    })
  }

  /** Elle yedeği arka plana bırakır; sırada bekleyen varsa yenisi eklenmez. */
  async requestManual(): Promise<void> {
    const { queue, tx, audit } = this.#o
    await tx.transaction(async () => {
      if (await queue.enqueue(ManualBackupJob, undefined, { uniqueKey: 'backup-manual', companyId: null }))
        await audit.record({ action: 'backup.request', outcome: 'success', resourceType: 'backup' })
    })
  }

  async nextRun(): Promise<Date | undefined> {
    const live = await this.#live()
    return live && nextCronRun(live.expr, this.#o.context.now())
  }

  /** Bitmemiş ya da başarısız son yedek işi */
  async lastJob(): Promise<{ running: boolean; error: string | null; createdAt: string } | undefined> {
    const row = await this.#o.tx
      .connectionForRead()
      .get<{ status: string; last_error: string | null; created_at: string }>(
        "SELECT status, last_error, created_at FROM core_jobs WHERE name IN (?, ?) AND status <> 'done' ORDER BY created_at DESC LIMIT 1",
        [BackupJob.name, ManualBackupJob.name]
      )
    return row && { running: row.status !== 'dead', error: row.last_error, createdAt: row.created_at }
  }

  async #stored(): Promise<StoredSchedule> {
    return this.#o.parameters.require<StoredSchedule>(SETTINGS)
  }

  async #live(): Promise<LiveSchedule | undefined> {
    const s = await this.#stored()
    return s.enabled ? { expr: parseCron(cronOf(s)), ...(s.since ? { since: new Date(s.since) } : {}) } : undefined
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
      let bytes = (await stat(join(partial, DATABASE))).size
      for (const row of rows) {
        if (await this.#copy(row.storage_key, row.size, partial, previous?.path)) bytes += row.size
        else missing.push(row.storage_key)
      }
      const info = { kind, createdAt: now.toISOString(), files: rows.length - missing.length, bytes, missing }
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

  /** Ayarlanan sayıda en yeni otomatik yedeği bırakır. */
  async prune(): Promise<number> {
    const { keep } = await this.#stored()
    const old = (await this.list()).filter((b) => b.kind === 'auto').slice(keep)
    for (const { path } of old) await rm(path, { recursive: true, force: true })
    return old.length
  }

  async health(): Promise<{ status: 'ok' | 'degraded'; details: Record<string, unknown> }> {
    const last = (await this.list())[0]
    const live = await this.#live()
    // Hiç yedek yoksa yeni kurulumdur; alınamayan yedek "jobs" denetiminde görünür.
    const taken = last && new Date(last.createdAt)
    const due = live && taken ? nextCronRun(live.expr, live.since && live.since > taken ? live.since : taken) : undefined
    const late = due !== undefined && this.#o.context.now().getTime() > due.getTime() + GRACE_MS
    const details = { schedule: live?.expr.source ?? __('kapalı'), last: last?.createdAt ?? null, missingFiles: last?.missing.length ?? 0, late }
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
  if (!existsSync(join(source, MANIFEST))) throw new ValidationError(__('Tamamlanmış bir yedek dizini değil: {source}', { source }))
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
