import { afterEach, describe, expect, it } from 'vitest'
import { ServiceUnavailableError } from '@atlas/kernel'
import { AsyncMutex, LockTimeoutError } from '../src/index.ts'
import { createTestDatabase } from './helpers.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('AsyncMutex zaman aşımı', () => {
  it('süre içinde alınamayan kilit LockTimeoutError verir ve kuyruktan çıkar', async () => {
    const mutex = new AsyncMutex()
    const release = await mutex.acquire()
    const waiting = mutex.acquire({ timeoutMs: 20 })
    await expect(waiting).rejects.toBeInstanceOf(LockTimeoutError)
    await expect(waiting).rejects.toMatchObject({ code: 'WRITE_LOCK_TIMEOUT', httpStatus: 503, retryAfterSeconds: 1 })
    expect(mutex.queueDepth).toBe(0)
    expect(mutex.metrics.timeouts).toBe(1)
    // Zaman aşımına uğrayan bekleyen sonraki sahibi engellemez
    const next = mutex.acquire({ timeoutMs: 1000 })
    release()
    const releaseNext = await next
    expect(mutex.locked).toBe(true)
    releaseNext()
    expect(mutex.locked).toBe(false)
  })

  it('süre içinde boşalan kilit normal alınır; zamanlayıcı sızmaz', async () => {
    const mutex = new AsyncMutex()
    const release = await mutex.acquire()
    const waiting = mutex.acquire({ timeoutMs: 1000 })
    setTimeout(release, 5)
    const releaseWaiting = await waiting
    expect(mutex.metrics.timeouts).toBe(0)
    releaseWaiting()
  })
})

describe('TransactionManager yazma kilidi zaman aşımı ve yavaş transaction', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>> | undefined
  afterEach(async () => env?.cleanup())

  it('takılan bir transaction varken diğer yazma 503 ile açıkça reddedilir; ilk iş tamamlanır', async () => {
    env = await createTestDatabase({ writeLockTimeoutMs: 30, slowTransactionMs: 40 })
    const e = env
    await e.db.writer.exec('CREATE TABLE test_items (id TEXT PRIMARY KEY)')
    const stuck = e.tx.transaction(async (uow) => {
      await uow.connection.run('INSERT INTO test_items VALUES (?)', ['a'])
      await sleep(80)
    })
    await sleep(5)
    const blocked = e.tx.transaction((uow) => uow.connection.run('INSERT INTO test_items VALUES (?)', ['b']))
    await expect(blocked).rejects.toBeInstanceOf(ServiceUnavailableError)
    await stuck
    expect(await e.db.reader().all('SELECT id FROM test_items')).toEqual([{ id: 'a' }])
    expect(e.slow).toHaveLength(1)
    expect(e.slow[0]).toMatchObject({ committed: true })
    expect(e.slow[0]!.heldMs).toBeGreaterThanOrEqual(40)
    // Kilit boşaldıktan sonra yazma yeniden mümkün
    await e.tx.transaction((uow) => uow.connection.run('INSERT INTO test_items VALUES (?)', ['c']))
  })
})
