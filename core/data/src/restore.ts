import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import type BetterSqlite3 from 'better-sqlite3'
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'

export interface RestoreOptions {
  /** Geri yüklenecek yedek dosyası (VACUUM INTO çıktısı). */
  readonly backupFile: string
  /** Üzerine yazılacak canlı veritabanı dosyası. */
  readonly targetFile: string
  /** Geri yüklemeden önce mevcut veritabanının güvenlik yedeğinin yazılacağı dizin. */
  readonly safetyBackupDir: string
  /** Güvenlik yedeği adındaki zaman damgası için. */
  readonly now: Date
}

export interface RestoreResult {
  readonly restoredFrom: string
  /** Geri yüklemeden önceki veritabanının yedeği (hedef yoksa null). */
  readonly safetyBackup: string | null
}

const require = createRequire(import.meta.url)

function openSqlite(file: string, options: BetterSqlite3.Options): BetterSqlite3.Database {
  const Database = require('better-sqlite3') as typeof BetterSqlite3
  return new Database(file, options)
}

/**
 * Yedekten geri dönüş (PDF 7.2, 8; upgrade öncesi yedeğin karşılığı).
 * Uygulama durmuşken çalışır: hedefe açık başka bağlantı varsa reddedilir.
 *
 * 1. Yedek doğrulanır: SQLite dosyası, `PRAGMA integrity_check` = ok, core şeması var.
 * 2. Hedef özel kilitle (locking_mode=EXCLUSIVE + BEGIN EXCLUSIVE) açılır; başka süreç
 *    bağlıysa ConflictError. Mevcut veri VACUUM INTO ile güvenlik yedeğine alınır.
 * 3. Yedek hedef dizinde geçici dosyaya kopyalanıp fsync edilir ve atomik rename ile
 *    yerine konur; eski -wal/-shm dosyaları silinir; izin 600.
 */
export function restoreDatabase(options: RestoreOptions): RestoreResult {
  const { backupFile, targetFile } = options
  if (!existsSync(backupFile)) throw new NotFoundError(__('Yedek bulunamadı: {backupFile}', { backupFile }))
  verifyBackup(backupFile)

  let safetyBackup: string | null = null
  if (existsSync(targetFile)) {
    const target = openSqlite(targetFile, { fileMustExist: true, timeout: 0 })
    try {
      target.pragma('locking_mode = EXCLUSIVE')
      try {
        target.exec('BEGIN EXCLUSIVE')
        target.exec('COMMIT')
      } catch (error) {
        if ((error as { code?: string }).code === 'SQLITE_BUSY') {
          throw new ConflictError(__('Veritabanı kullanımda: geri yüklemeden önce uygulamayı (http/worker) durdurun.'), { cause: error })
        }
        throw error
      }
      mkdirSync(options.safetyBackupDir, { recursive: true, mode: 0o700 })
      const stamp = options.now.toISOString().replace(/[:.]/g, '-')
      safetyBackup = join(options.safetyBackupDir, `${basename(targetFile, '.db')}-pre-restore-${stamp}.db`)
      if (existsSync(safetyBackup)) throw new ConflictError(__('Güvenlik yedeği hedefi zaten var: {safetyBackup}', { safetyBackup }))
      target.prepare('VACUUM INTO ?').run(safetyBackup)
      if (process.platform !== 'win32') chmodSync(safetyBackup, 0o600)
      target.pragma('wal_checkpoint(TRUNCATE)')
    } finally {
      target.close()
    }
  } else {
    mkdirSync(dirname(targetFile), { recursive: true })
  }

  const temp = join(dirname(targetFile), `.${basename(targetFile)}.restore-${process.pid}`)
  try {
    copyFileSync(backupFile, temp)
    const fd = openSync(temp, 'r+')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    if (process.platform !== 'win32') chmodSync(temp, 0o600)
    for (const suffix of ['-wal', '-shm']) rmSync(targetFile + suffix, { force: true })
    renameSync(temp, targetFile)
  } finally {
    rmSync(temp, { force: true })
  }
  return { restoredFrom: backupFile, safetyBackup }
}

function verifyBackup(file: string): void {
  let db: BetterSqlite3.Database
  try {
    db = openSqlite(file, { readonly: true, fileMustExist: true })
  } catch (error) {
    throw new ValidationError(__('Yedek açılamadı: {message}', { message: (error as Error).message }), [], { cause: error })
  }
  try {
    let integrity: string
    try {
      integrity = String(db.pragma('integrity_check', { simple: true }))
    } catch (error) {
      throw new ValidationError(__('Yedek geçerli bir SQLite veritabanı değil: {message}', { message: (error as Error).message }), [], { cause: error })
    }
    if (integrity !== 'ok') throw new ValidationError(__('Yedek bütünlük denetiminden geçmedi: {integrity}', { integrity }))
    const schema = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'core_schema'").get()
    if (!schema) throw new ValidationError(__('Yedek bir Atlas veritabanı değil (core_schema yok).'))
  } finally {
    db.close()
  }
}
