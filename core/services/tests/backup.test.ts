import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, Logger, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { AuditService } from '@atlas/core-security'
import { BackupService, FileService, JobQueue, LocalBlobStore, ParameterStore, Scheduler, restoreBackup } from '../src/index.ts'

const pdf = (n: number) => new Uint8Array([0x25, 0x50, 0x44, 0x46, n])
const DAY = 24 * 60 * 60_000

let dir: string
let clock: FixedClock
let db: SqliteDatabaseManager
let backups: BackupService
let queue: JobQueue
let scheduler: Scheduler
let upload: (n: number) => ReturnType<FileService['store']>
const path = (...parts: string[]) => join(dir, ...parts)

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-backup-'))
  db = new SqliteDatabaseManager({ filename: path('atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  const context = new ExecutionContext({ clock, ids })
  const tx = new TransactionManager({ database: db, context, ids })
  const store = new FileService({ tx, context, ids, blobs: new LocalBlobStore(path('storage')) })
  queue = new JobQueue({ tx, context, ids })
  backups = new BackupService({
    database: db,
    context,
    logger: new Logger({ level: 'fatal', context, sink: () => {} }),
    queue,
    directory: path('backups'),
    storageDir: path('storage'),
    tx,
    parameters: new ParameterStore({ tx, context }),
    audit: new AuditService({ tx, context, ids }),
  })
  scheduler = new Scheduler({ queue, tx, context, ids, logger: new Logger({ level: 'fatal', context, sink: () => {} }) })
  upload = (n) => context.run({ principal: userPrincipal('u1'), companyId: 'c1' }, () => store.store({ name: `belge-${n}.pdf`, data: pdf(n) }))
})
afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const contents = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => readFileSync(join(e.parentPath, e.name))[4])
    .sort()

describe('tam yedek (ADR-0055)', () => {
  it('veritabanını ve dosyaları yedekler; değişmeyen dosyayı yeniden kopyalamaz', async () => {
    await upload(1)
    const first = await backups.create('auto')
    expect(first).toMatchObject({ files: 1, missing: [] })
    clock.advance(DAY)
    await upload(2)
    const second = await backups.create('auto')
    expect(contents(join(first.path, 'files'))).toEqual([1])
    expect(contents(join(second.path, 'files'))).toEqual([1, 2])
    const shared = readdirSync(join(first.path, 'files'), { recursive: true, withFileTypes: true }).find((e) => e.isFile())!
    expect(statSync(join(shared.parentPath, shared.name)).nlink).toBe(2)
    if (process.platform !== 'win32') expect(statSync(second.path).mode & 0o077).toBe(0)
  })

  it('en yeni otomatik yedekleri saklar, elle alınanı ve başka dosyaları silmez', async () => {
    await backups.configure({ ...(await backups.schedule()), keep: 2 })
    const manual = await backups.create('manual')
    writeFileSync(path('backups', 'atlas-finance-0.1.0-to-0.2.0.db'), 'x')
    const autos: string[] = []
    for (let i = 0; i < 4; i++) {
      clock.advance(DAY)
      autos.push((await backups.create('auto')).path)
    }
    expect(await backups.prune()).toBe(2)
    expect(autos.map((p) => existsSync(p))).toEqual([false, false, true, true])
    expect(existsSync(manual.path)).toBe(true)
    expect(existsSync(path('backups', 'atlas-finance-0.1.0-to-0.2.0.db'))).toBe(true)
  })

  it('her gece çalışacak iş kaydedilir; geciken yedek ve eksik dosya sağlıkta görünür', async () => {
    expect(queue.schedules()).toMatchObject([{ name: 'core.backup', perCompany: false }])
    expect((await backups.health()).status).toBe('ok')
    await backups.create('auto')
    clock.advance(DAY / 2)
    expect((await backups.health()).status).toBe('ok')
    clock.advance(DAY)
    expect((await backups.health()).status).toBe('degraded')
    await upload(1)
    rmSync(path('storage'), { recursive: true })
    expect((await backups.create('auto')).missing).toHaveLength(1)
    expect(await backups.health()).toMatchObject({ status: 'degraded', details: { missingFiles: 1 } })
  })

  it('yöneticinin saati worker yeniden başlamadan geçerli olur; geçmiş saat telafi edilmez', async () => {
    const at = (iso: string) => {
      clock.set(iso)
      return scheduler.runDue()
    }
    await at('2026-06-01T10:00:00.000Z') // Pazartesi 13.00 İstanbul
    // 12.00 bugün geçti: hemen değil, sıradaki seçili günde çalışır
    await backups.configure({ enabled: true, days: [1, 3], time: '12:00', keep: 5 })
    expect((await backups.nextRun())?.toISOString()).toBe('2026-06-03T09:00:00.000Z')
    expect(await at('2026-06-01T10:01:00.000Z')).toBe(0)
    expect(await at('2026-06-02T09:01:00.000Z')).toBe(0)
    expect(await at('2026-06-03T09:01:00.000Z')).toBe(1)
    await backups.configure({ enabled: false, days: [], time: '12:00', keep: 5 })
    expect(await backups.nextRun()).toBeUndefined()
    expect(await at('2026-06-08T09:01:00.000Z')).toBe(0)
    expect((await scheduler.list())[0]).toMatchObject({ cron: 'kapalı', nextRunAt: null })
    // Yeniden açılınca kapalı kaldığı günler telafi edilmez
    expect(await backups.schedule()).toMatchObject({ days: [1, 3] })
    await backups.configure({ enabled: true, days: [1, 3], time: '12:00', keep: 5 })
    expect(await scheduler.runDue()).toBe(0)
    expect(await db.reader().all("SELECT action FROM core_audit_log WHERE action = 'backup.configure'")).toHaveLength(3)
  })

  it('geçersiz ayarı reddeder', async () => {
    await expect(backups.configure({ enabled: true, days: [], time: '25:00', keep: 0 })).rejects.toMatchObject({
      issues: [{ path: 'days' }, { path: 'time' }, { path: 'keep' }],
    })
    await expect(backups.configure({ enabled: true, days: [9], time: '02:00', keep: 1 })).rejects.toThrow(/geçersiz/)
  })

  it('yarıda kalan yedek listede görünmez ve geri yüklenmez', async () => {
    mkdirSync(path('backups', 'atlas-auto-2026-05-31.partial'), { recursive: true })
    expect(await backups.list()).toEqual([])
    const source = path('backups', 'atlas-auto-2026-05-31.partial')
    expect(() => restoreBackup({ source, targetFile: path('yeni.db'), storageDir: path('storage'), safetyBackupDir: path('backups'), now: clock.now() })).toThrow(/Tamamlanmış/)
  })

  it('dizinden geri yükler: silinen dosyalar gelir, sonradan yüklenenler kalır', async () => {
    const kept = await upload(1)
    const { path: source } = await backups.create('manual')
    rmSync(path('storage'), { recursive: true })
    await upload(2)
    await db.close()
    const result = restoreBackup({ source, targetFile: db.filename, storageDir: path('storage'), safetyBackupDir: path('backups'), now: clock.now() })
    expect(result).toMatchObject({ files: 1 })
    expect(existsSync(result.safetyBackup!)).toBe(true)
    expect(contents(path('storage'))).toEqual([1, 2])
    await db.open()
    expect(await db.reader().all('SELECT id FROM core_files')).toEqual([{ id: kept.id }])
  })
})
