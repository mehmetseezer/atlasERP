import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConflictError, ValidationError } from '@atlas/kernel'
import { SqliteDatabaseManager, ensureCoreSchema, restoreDatabase } from '../src/index.ts'

const NOW = new Date('2026-12-16T12:00:00.000Z')
let dir: string | undefined
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

async function openDb(file: string) {
  const db = new SqliteDatabaseManager({ filename: file })
  await db.open()
  await ensureCoreSchema(db, () => NOW)
  return db
}

describe('restoreDatabase (yedekten geri dönüş)', () => {
  it('yedeği geri yükler, önce mevcut verinin güvenlik yedeğini alır; dosya izni 600', async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-restore-'))
    const file = join(dir, 'atlas.db')
    const db = await openDb(file)
    await db.writer.exec("CREATE TABLE test_x (id TEXT PRIMARY KEY); INSERT INTO test_x VALUES ('yedekten-once')")
    const backup = await db.backup(join(dir, 'backups', 'b1.db'))
    await db.writer.run("INSERT INTO test_x VALUES ('yedekten-sonra')")
    await db.close()

    const result = restoreDatabase({ backupFile: backup, targetFile: file, safetyBackupDir: join(dir, 'backups'), now: NOW })
    expect(result.safetyBackup).toBe(join(dir, 'backups', 'atlas-pre-restore-2026-12-16T12-00-00-000Z.db'))
    if (process.platform !== 'win32') {
      expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(statSync(result.safetyBackup!).mode & 0o777).toBe(0o600)
    }

    const restored = await openDb(file)
    expect(await restored.reader().all('SELECT id FROM test_x')).toEqual([{ id: 'yedekten-once' }])
    await restored.close()
    // Güvenlik yedeği geri yükleme öncesi son durumu taşır
    const safety = await openDb(result.safetyBackup!)
    expect(await safety.reader().all('SELECT id FROM test_x ORDER BY id')).toEqual([{ id: 'yedekten-once' }, { id: 'yedekten-sonra' }])
    await safety.close()
  })

  it('uygulama veritabanını açık tutarken geri yükleme reddedilir; dosya değişmez', async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-restore-'))
    const file = join(dir, 'atlas.db')
    const db = await openDb(file)
    const backup = await db.backup(join(dir, 'backups', 'b1.db'))
    await db.writer.exec("CREATE TABLE test_live (id TEXT PRIMARY KEY); INSERT INTO test_live VALUES ('canli')")
    try {
      expect(() => restoreDatabase({ backupFile: backup, targetFile: file, safetyBackupDir: join(dir!, 'backups'), now: NOW })).toThrow(
        ConflictError
      )
      expect(await db.reader().all('SELECT id FROM test_live')).toEqual([{ id: 'canli' }])
    } finally {
      await db.close()
    }
  })

  it('bozuk ya da Atlas olmayan yedek reddedilir', () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-restore-'))
    const junk = join(dir, 'junk.db')
    writeFileSync(junk, 'bu bir veritabanı değil')
    const target = join(dir, 'atlas.db')
    expect(() => restoreDatabase({ backupFile: junk, targetFile: target, safetyBackupDir: dir!, now: NOW })).toThrow(ValidationError)
    expect(existsSync(target)).toBe(false)
  })
})
