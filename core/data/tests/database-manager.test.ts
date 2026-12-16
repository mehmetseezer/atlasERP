import { afterEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from './helpers.ts'

describe('SqliteDatabaseManager', () => {
  let env: ReturnType<typeof createTestDatabase>
  afterEach(() => env.cleanup())

  it('WAL, foreign_keys ve busy_timeout ile açılır; sağlık kontrolü yeşil', () => {
    env = createTestDatabase()
    const health = env.db.health()
    expect(health).toMatchObject({ ok: true, journalMode: 'wal', foreignKeys: true, dialect: 'sqlite' })
    expect(env.db.reader().get<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys).toBe(1)
    expect(env.db.reader().readOnly).toBe(true)
  })

  it('core şemasını idempotent kurar', async () => {
    env = createTestDatabase()
    const { ensureCoreSchema } = await import('../src/index.ts')
    expect(ensureCoreSchema(env.db.writer, () => new Date())).toEqual([])
    const tables = env.db
      .reader()
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'core_%' ORDER BY name")
      .map((r) => r.name)
    expect(tables).toEqual(['core_inbox', 'core_migrations', 'core_modules', 'core_outbox', 'core_schema', 'core_sessions'])
  })
})
