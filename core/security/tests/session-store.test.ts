import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { SESSION_USER_KEY, SqliteSessionStore } from '../src/index.ts'

class TestClock {
  current = new Date('2026-12-16T10:00:00.000Z')
  now(): Date {
    return new Date(this.current)
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms)
  }
}

const MINUTE = 60_000

describe('SqliteSessionStore (PDF 8.5: core_sessions)', () => {
  let dir: string
  let db: SqliteDatabaseManager
  let clock: TestClock
  let store: SqliteSessionStore

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-sessions-'))
    db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
    await db.open()
    await ensureCoreSchema(db, () => new Date())
    clock = new TestClock()
    const tx = new TransactionManager({ database: db, context: new ExecutionContext(), ids: new UlidGenerator() })
    store = new SqliteSessionStore({ tx, clock, idleTimeoutMs: 30 * MINUTE, absoluteTimeoutMs: 120 * MINUTE })
  })

  afterEach(async () => {
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('oturum kimliğini yalnızca SHA-256 özetiyle saklar', async () => {
    await store.write('raw-session-id', { [SESSION_USER_KEY]: 'u-1', theme: 'dark' })
    const rows = await db.reader().all<{ id_hash: string; user_id: string }>('SELECT id_hash, user_id FROM core_sessions')
    expect(rows).toEqual([{ id_hash: SqliteSessionStore.hashId('raw-session-id'), user_id: 'u-1' }])
    expect(JSON.stringify(rows)).not.toContain('raw-session-id')
    expect(await store.read('raw-session-id')).toEqual({ [SESSION_USER_KEY]: 'u-1', theme: 'dark' })
    expect(await store.read('another-id')).toBeNull()
  })

  it('boşta zaman aşımında oturumu düşürür; touch süreyi uzatır', async () => {
    await store.write('s', { a: 1 })
    clock.advance(25 * MINUTE)
    await store.touch('s')
    clock.advance(25 * MINUTE)
    expect(await store.read('s')).toEqual({ a: 1 })
    clock.advance(31 * MINUTE)
    expect(await store.read('s')).toBeNull()
    expect(await db.reader().get('SELECT COUNT(*) AS n FROM core_sessions')).toEqual({ n: 0 })
  })

  it('mutlak zaman aşımı yazımlarla uzatılamaz', async () => {
    await store.write('s', { a: 1 })
    for (let i = 0; i < 5; i++) {
      clock.advance(20 * MINUTE)
      await store.write('s', { a: i })
    }
    expect(await store.read('s')).toEqual({ a: 4 })
    clock.advance(21 * MINUTE)
    expect(await store.read('s')).toBeNull()
  })

  it('destroy ve purgeExpired kayıtları siler', async () => {
    await store.write('a', {})
    await store.write('b', {})
    await store.destroy('a')
    expect(await store.read('a')).toBeNull()
    clock.advance(31 * MINUTE)
    expect(await store.purgeExpired()).toBe(1)
  })
})
