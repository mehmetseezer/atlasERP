import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SqliteDatabaseManager } from '../src/index.ts'

/** Süreci en az birkaç yüz ms meşgul eden sorgu */
const HEAVY = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000000) SELECT SUM(i) AS total FROM n'

/** İş sürerken olay döngüsünün en uzun durması (ms) */
async function longestPause(work: () => Promise<unknown>): Promise<number> {
  let longest = 0
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    longest = Math.max(longest, now - last)
    last = now
  }, 2)
  await work()
  await new Promise((resolve) => setTimeout(resolve, 5))
  clearInterval(timer)
  return longest
}

describe('ayrı iş parçacığında okuma ve süreçler arası yazma kilidi (ADR-0056)', () => {
  let dir: string
  let db: SqliteDatabaseManager
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-thread-'))
    db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db'), readThreads: true, busyTimeoutMs: 2000 })
    await db.open()
    await db.writer.exec("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, b BLOB); INSERT INTO t VALUES ('a', 1, x'0102');")
  })
  afterEach(async () => {
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('ağır sorgu sürerken süreç durmaz', async () => {
    const started = performance.now()
    const pause = await longestPause(() => db.reader().get(HEAVY))
    const took = performance.now() - started
    expect(took).toBeGreaterThan(100)
    expect(pause).toBeLessThan(took / 2)
  })

  it('sorgu sonucu, hata kodu, salt okunurluk ve sağlık aynı bağlantıdaki gibidir', async () => {
    expect(await db.reader().all('SELECT id, n FROM t WHERE id = ?', ['a'])).toEqual([{ id: 'a', n: 1 }])
    const blob = await db.reader().get<{ b: Uint8Array }>('SELECT b FROM t')
    expect(Buffer.from(blob!.b).equals(Buffer.from([1, 2]))).toBe(true)
    await expect(db.reader().run("INSERT INTO t VALUES ('b', 2, NULL)")).rejects.toMatchObject({ code: 'SQLITE_READONLY' })
    await expect(db.reader().all('SELECT * FROM yok')).rejects.toThrow(/no such table/)
    expect(await db.health()).toMatchObject({ ok: true, foreignKeys: true })
  })

  it('okuma transaction\'ı tutarlı görüntü verir', async () => {
    const trx = await db.beginRead()
    const count = async () => ((await trx.rawQuery('SELECT COUNT(*) AS n FROM t')) as unknown as Array<{ n: number }>)[0]!.n
    expect(await count()).toBe(1)
    await db.writer.run("INSERT INTO t VALUES ('b', 2, NULL)")
    expect(await count()).toBe(1)
    await trx.commit()
    expect((await db.reader().get<{ n: number }>('SELECT COUNT(*) AS n FROM t'))!.n).toBe(2)
  })

  it('kilidi başka bağlantı tutarken yazma süreci durdurmadan bekler, süre dolunca hata verir', async () => {
    const other = new Database(join(dir, 'atlas.db'))
    try {
      other.exec('BEGIN IMMEDIATE')
      setTimeout(() => other.exec('COMMIT'), 400)
      const pause = await longestPause(async () => {
        const trx = await db.beginWrite()
        await trx.rawQuery("INSERT INTO t VALUES ('c', 3, NULL)")
        await trx.commit()
      })
      expect(pause).toBeLessThan(200)
      other.exec('BEGIN IMMEDIATE')
      await expect(db.beginWrite()).rejects.toMatchObject({ code: 'SQLITE_BUSY' })
      other.exec('COMMIT')
      await (await db.beginWrite()).rollback()
    } finally {
      other.close()
    }
  })
})
