import { afterEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from './helpers.ts'

describe('SqliteDatabaseManager', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>>
  afterEach(async () => env.cleanup())

  it('WAL, foreign_keys ve busy_timeout ile açılır; sağlık kontrolü yeşil', async () => {
    env = await createTestDatabase()
    const health = await env.db.health()
    expect(health).toMatchObject({ ok: true, journalMode: 'wal', foreignKeys: true, dialect: 'sqlite' })
    expect((await env.db.reader().get<{ foreign_keys: number }>('PRAGMA foreign_keys'))?.foreign_keys).toBe(1)
    expect(env.db.reader().readOnly).toBe(true)
  })

  it('core şemasını idempotent kurar', async () => {
    env = await createTestDatabase()
    const { ensureCoreSchema } = await import('../src/index.ts')
    expect(await ensureCoreSchema(env.db, () => new Date())).toEqual([])
    const tables = (
      await env.db
        .reader()
        .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'core_%' ORDER BY name")
    ).map((r) => r.name)
    expect(tables).toEqual([
      'core_activity',
      'core_api_tokens',
      'core_audit_log',
      'core_credentials',
      'core_custom_fields',
      'core_custom_values',
      'core_files',
      'core_followers',
      'core_idempotency',
      'core_inbox',
      'core_jobs',
      'core_messages',
      'core_migrations',
      'core_modules',
      'core_notification_prefs',
      'core_notifications',
      'core_outbox',
      'core_parameters',
      'core_password_resets',
      'core_public_links',
      'core_saved_views',
      'core_schedule_locks',
      'core_schema',
      'core_secrets',
      'core_sequence_overrides',
      'core_sequences',
      'core_sessions',
      'core_tour_seen',
      'core_user_photos',
      'core_user_preferences',
    ])
  })
})

describe('dosya güvenliği ve yedek (PDF 5.4, 8)', () => {
  it('veritabanı dosyası 600 izinle açılır; VACUUM INTO tutarlı ve 600 izinli yedek verir', async () => {
    const { statSync } = await import('node:fs')
    const { join, dirname } = await import('node:path')
    const env = await createTestDatabase()
    try {
      const file = env.db.filename
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
      await env.db.writer.exec("CREATE TABLE test_x (id TEXT PRIMARY KEY); INSERT INTO test_x VALUES ('a');")
      const target = join(dirname(file), 'backups', 'yedek.db')
      expect(await env.db.backup(target)).toBe(target)
      if (process.platform !== 'win32') expect(statSync(target).mode & 0o777).toBe(0o600)
      const Database = (await import('better-sqlite3')).default
      const copy = new Database(target, { readonly: true })
      expect(copy.prepare('SELECT id FROM test_x').all()).toEqual([{ id: 'a' }])
      copy.close()
      await expect(env.db.backup(target)).rejects.toThrow(/zaten var/)
    } finally {
      await env.cleanup()
    }
  })
})

describe('splitStatements', () => {
  it('tetikleyici gövdesini bölmez', async () => {
    const { splitStatements } = await import('../src/connection.ts')
    expect(
      splitStatements(
        `CREATE TABLE t (a INT); CREATE TRIGGER x BEFORE DELETE ON t BEGIN SELECT RAISE(ABORT, 'no'); SELECT 1; END; SELECT 2;`
      )
    ).toEqual([
      'CREATE TABLE t (a INT)',
      "CREATE TRIGGER x BEFORE DELETE ON t BEGIN SELECT RAISE(ABORT, 'no'); SELECT 1; END",
      'SELECT 2',
    ])
  })
})
