import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, FixedClock, Logger, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { defineJob, type CommandBus, type QueryBus } from '@atlas/sdk'
import { JobQueue, JobWorker, Scheduler, nextCronRun, parseCron } from '../src/index.ts'

const MIN = 60_000
let dir: string
let db: SqliteDatabaseManager
let tx: TransactionManager
let context: ExecutionContext
let clock: FixedClock
let ids: UlidGenerator
let queue: JobQueue
let worker: JobWorker
let logger: Logger

const noBus = {} as CommandBus & QueryBus

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-jobs-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T07:00:00.000Z') // İstanbul 10:00, Pazartesi
  ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  logger = new Logger({ level: 'error', context, sink: () => {} })
  tx = new TransactionManager({ database: db, context, ids })
  queue = new JobQueue({ tx, context, ids, defaultMaxAttempts: 3 })
  worker = new JobWorker({ queue, context, ids, commands: noBus, queries: noBus, logger, backoffBaseMs: 1000 })
})

afterEach(async () => {
  await worker.stop()
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const ali = userPrincipal('u-ali', { permissions: [] })
const as = <T>(companyId: string, fn: () => Promise<T>) => context.run({ principal: ali, companyId, correlationId: 'corr-9' }, fn)

describe('cron', () => {
  it('ifadeleri ayrıştırır ve sonraki çalışmayı İstanbul saatine göre bulur', () => {
    const at = (cron: string, after: string) => nextCronRun(parseCron(cron), new Date(after))?.toISOString()
    expect(at('0 8 * * *', '2026-06-01T07:00:00Z')).toBe('2026-06-02T05:00:00.000Z')
    expect(at('*/15 * * * *', '2026-06-01T07:07:00Z')).toBe('2026-06-01T07:15:00.000Z')
    expect(at('30 9 * * 1-5', '2026-06-05T08:00:00Z')).toBe('2026-06-08T06:30:00.000Z') // Cuma sonrası Pazartesi
    expect(at('0 0 1 * *', '2026-06-01T07:00:00Z')).toBe('2026-06-30T21:00:00.000Z')
    expect(at('0 12 * * 7', '2026-06-01T07:00:00Z')).toBe('2026-06-07T09:00:00.000Z')
    expect(() => parseCron('* * *')).toThrow(/5 alan/)
    expect(() => parseCron('61 * * * *')).toThrow(/dakika/)
  })
})

describe('JobQueue ve JobWorker', () => {
  it('işi şirket ve kullanıcı bağlamıyla çalıştırır', async () => {
    const Send = defineJob<{ to: string }>('mail.send')
    const seen: unknown[] = []
    queue.register('mail', {
      job: Send,
      handle: (payload, ctx) => {
        const state = context.current()
        seen.push([payload, ctx.companyId, ctx.attempt, state?.principal?.kind, state?.principal?.onBehalfOf, ctx.correlationId])
      },
    })
    await as('c1', () => queue.enqueue(Send, { to: 'a@b.c' }))
    expect(await worker.drain()).toMatchObject({ claimed: 1, done: 1 })
    expect(seen).toEqual([[{ to: 'a@b.c' }, 'c1', 1, 'system', 'u-ali', 'corr-9']])
    expect(await queue.status()).toMatchObject({ done: 1, pending: 0 })
  })

  it('transaction geri alınırsa iş kuyruğa girmez; gecikmeli iş vaktinde çalışır', async () => {
    const J = defineJob('mail.later')
    let runs = 0
    queue.register('mail', { job: J, handle: () => void runs++ })
    await expect(
      as('c1', () =>
        tx.transaction(async () => {
          await queue.enqueue(J, undefined)
          throw new Error('iptal')
        })
      )
    ).rejects.toThrow('iptal')
    await as('c1', () => queue.enqueue(J, undefined, { delayMs: 10 * MIN }))
    expect((await worker.drain()).claimed).toBe(0)
    clock.advance(10 * MIN)
    expect((await worker.drain()).done).toBe(1)
    expect(runs).toBe(1)
  })

  it('başarısız iş geri çekilmeyle denenir, sonra dead olur ve yeniden kuyruğa alınabilir', async () => {
    const J = defineJob('mail.flaky')
    let fail = true
    queue.register('mail', {
      job: J,
      maxAttempts: 2,
      handle: () => {
        if (fail) throw new Error('smtp yok')
      },
    })
    await as('c1', () => queue.enqueue(J, undefined))
    expect(await worker.runOnce()).toMatchObject({ retried: 1 })
    expect((await worker.runOnce()).claimed).toBe(0)
    clock.advance(1000)
    expect(await worker.runOnce()).toMatchObject({ dead: 1 })
    const [dead] = await queue.list('dead')
    expect(dead).toMatchObject({ attempts: 2, lastError: 'smtp yok' })
    fail = false
    expect(await queue.retry(dead!.id, clock.now())).toBe(true)
    expect(await worker.runOnce()).toMatchObject({ done: 1 })
  })

  it('uniqueKey bekleyen aynı işi tekrar eklemez; modül başka modülün işini kuyruğa alamaz', async () => {
    const J = defineJob<{ n: number }>('mail.digest')
    queue.register('mail', { job: J, handle: () => {} })
    expect(await as('c1', () => queue.enqueue(J, { n: 1 }, { uniqueKey: 'gün' }))).toBe(true)
    expect(await as('c1', () => queue.enqueue(J, { n: 2 }, { uniqueKey: 'gün' }))).toBe(false)
    expect(await as('c2', () => queue.enqueue(J, { n: 3 }, { uniqueKey: 'gün' }))).toBe(true)
    await expect(as('c1', () => queue.accessFor('sales').enqueue(J, { n: 1 }))).rejects.toThrow(/kendi işlerini/)
    await worker.drain()
    expect(await as('c1', () => queue.enqueue(J, { n: 4 }, { uniqueKey: 'gün' }))).toBe(true)
  })

  it('zaman aşımı ve tamamlanan işlerin temizliği', async () => {
    const Slow = defineJob('mail.slow')
    queue.register('mail', { job: Slow, timeoutMs: 20, maxAttempts: 1, handle: () => new Promise((r) => setTimeout(r, 500)) })
    await as('c1', () => queue.enqueue(Slow, undefined))
    expect(await worker.runOnce()).toMatchObject({ dead: 1 })
    expect((await queue.list('dead'))[0]?.lastError).toMatch(/bitmedi/)
    const Quick = defineJob('mail.quick')
    queue.register('mail', { job: Quick, handle: () => {} })
    await as('c1', () => queue.enqueue(Quick, undefined))
    await worker.drain()
    clock.advance(8 * 24 * 60 * MIN)
    expect(await queue.purge(new Date(clock.now().getTime() - 7 * 24 * 60 * MIN))).toBe(1)
  })

  it('drain arka plan turunun aldığı işi de bekler', async () => {
    const Slow = defineJob<void>('mail.slow')
    let finished = false
    const started = Promise.withResolvers<void>()
    queue.register('mail', {
      job: Slow,
      handle: async () => {
        started.resolve()
        await new Promise((resolve) => setTimeout(resolve, 100))
        finished = true
      },
    })
    worker.start()
    await as('c1', () => queue.enqueue(Slow, undefined))
    await started.promise
    await worker.drain()
    expect(finished).toBe(true)
    expect(await queue.status()).toMatchObject({ done: 1, processing: 0 })
  })
})

describe('Scheduler', () => {
  it('ilk görüşte referans kaydeder, vakti gelince şirket başına bir kez kuyruğa alır', async () => {
    const Daily = defineJob('mail.daily')
    let runs: Array<string | undefined> = []
    queue.register('mail', { job: Daily, handle: (_p, ctx) => void runs.push(ctx.companyId) })
    queue.schedule('mail', { name: 'mail.daily-8', job: Daily, cron: '0 8 * * *' })
    queue.schedule('mail', { name: 'mail.global', job: Daily, cron: '0 * * * *', perCompany: false })
    const scheduler = new Scheduler({ queue, tx, context, ids, logger, companies: async () => ['c1', 'c2'] })
    expect(await scheduler.runDue()).toBe(0)
    clock.advance(30 * MIN) // 10:30
    expect(await scheduler.runDue()).toBe(0)
    clock.advance(30 * MIN) // 11:00 → saatlik
    expect(await scheduler.runDue()).toBe(1)
    expect(await scheduler.runDue()).toBe(0)
    await worker.drain()
    expect(runs).toEqual([undefined])
    runs = []
    clock.advance(21 * 60 * MIN) // ertesi gün 08:00 (saatlik de)
    expect(await scheduler.runDue()).toBe(3)
    await worker.drain()
    expect(runs.sort()).toEqual(['c1', 'c2', undefined].sort())
    const list = await scheduler.list()
    expect(list.find((s) => s.name === 'mail.daily-8')?.nextRunAt).toBe('2026-06-03T05:00:00.000Z')
    expect(await scheduler.runDue({ force: 'mail.global' })).toBe(1)
  })
})
