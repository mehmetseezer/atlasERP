import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, DomainError, InfrastructureError, userPrincipal } from '@atlas/kernel'
import { createTestDatabase } from './helpers.ts'

describe('TransactionManager / UnitOfWork', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>>

  beforeEach(async () => {
    env = await createTestDatabase()
    await env.db.writer.exec(`CREATE TABLE test_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, name TEXT NOT NULL)`)
  })
  afterEach(async () => env.cleanup())

  const countItems = async () => (await env.db.reader().get<{ n: number }>('SELECT COUNT(*) n FROM test_items'))!.n
  const countOutbox = async () => (await env.db.reader().get<{ n: number }>('SELECT COUNT(*) n FROM core_outbox'))!.n

  it('commit: veri ve outbox olayı birlikte yazılır; bağlam bilgisi zarfa geçer; afterCommit çalışır', async () => {
    let woke = false
    await env.context.run({ companyId: 'co-A', correlationId: 'corr-1', principal: userPrincipal('u-1') }, () =>
      env.tx.transaction(async (uow) => {
        await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', ['1', 'co-A', 'kalem'])
        uow.recordEvent({ name: 'test.item-created.v1', payload: { id: '1' } })
        uow.afterCommit(() => {
          woke = true
        })
      })
    )
    expect(await countItems()).toBe(1)
    const event = (await env.db.reader().get<Record<string, unknown>>('SELECT * FROM core_outbox'))!
    expect(event).toMatchObject({
      event_name: 'test.item-created.v1',
      company_id: 'co-A',
      actor_id: 'u-1',
      correlation_id: 'corr-1',
      status: 'pending',
    })
    expect(JSON.parse(event.payload as string)).toEqual({ id: '1' })
    expect(woke).toBe(true)
  })

  it('hata: aggregate değişikliği ve outbox kaydı birlikte geri alınır (PDF 10.3 Transaction)', async () => {
    let woke = false
    await expect(
      env.context.run({ companyId: 'co-A' }, () =>
        env.tx.transaction(async (uow) => {
          await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', ['1', 'co-A', 'kalem'])
          uow.recordEvent({ name: 'test.item-created.v1', payload: {} })
          uow.afterCommit(() => {
            woke = true
          })
          await Promise.resolve()
          throw new DomainError('kural ihlali')
        })
      )
    ).rejects.toBeInstanceOf(DomainError)
    expect(await countItems()).toBe(0)
    expect(await countOutbox()).toBe(0)
    expect(woke).toBe(false)
  })

  it('aktif UoW Execution Context ile taşınır; REQUIRED iç çağrı aynı transaction’a katılır', async () => {
    await env.context.run({}, () =>
      env.tx.transaction(async (outer) => {
        await new Promise((r) => setTimeout(r, 1))
        expect(env.tx.current()).toBe(outer)
        expect(env.context.get().uow).toBe(outer)
        await env.tx.transaction((inner) => {
          expect(inner).toBe(outer)
        })
      })
    )
    expect(env.tx.current()).toBeUndefined()
  })

  it('SQLite’ta aktif yazma transaction’ı içinde REQUIRES_NEW açık hata verir', async () => {
    await expect(
      env.tx.transaction(() => env.tx.transaction(() => 1, { propagation: 'REQUIRES_NEW' }))
    ).rejects.toThrow(/tek yazarlıdır/)
  })

  it('eşzamanlı yazma transaction’ları sırayla çalışır (writer queue), iç içe geçmez', async () => {
    const timeline: string[] = []
    const work = (name: string, delay: number) =>
      env.tx.transaction(async (uow) => {
        timeline.push(`begin:${name}`)
        await new Promise((r) => setTimeout(r, delay))
        await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', [name, 'co', name])
        timeline.push(`end:${name}`)
      })
    await Promise.all([work('a', 10), work('b', 1), work('c', 5)])
    expect(timeline).toEqual(['begin:a', 'end:a', 'begin:b', 'end:b', 'begin:c', 'end:c'])
    expect(await countItems()).toBe(3)
    expect(env.db.writeLock.metrics.acquisitions).toBeGreaterThanOrEqual(3)
  })

  it('okuyucular commit edilmemiş veriyi görmez (WAL izolasyonu)', async () => {
    await env.tx.transaction(async (uow) => {
      await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', ['1', 'co', 'x'])
      expect(await countItems()).toBe(0)
    })
    expect(await countItems()).toBe(1)
  })

  it('salt-okunur transaction yazamaz ve olay yayımlayamaz', async () => {
    await expect(
      env.tx.transaction((uow) => uow.recordEvent({ name: 'x.y.v1', payload: {} }), { readOnly: true })
    ).rejects.toBeInstanceOf(InfrastructureError)
    await expect(
      env.tx.transaction((uow) => uow.connection.run('INSERT INTO test_items VALUES (?,?,?)', ['1', 'c', 'n']), {
        readOnly: true,
      })
    ).rejects.toBeInstanceOf(InfrastructureError)
  })

  it('sürücü kısıt hatalarını ConflictError’a eşler', async () => {
    await expect(
      env.tx.transaction(async (uow) => {
        await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', ['1', 'co', 'x'])
        await uow.connection.run('INSERT INTO test_items VALUES (?, ?, ?)', ['1', 'co', 'y'])
      })
    ).rejects.toBeInstanceOf(ConflictError)
    expect(await countItems()).toBe(0)
  })
})
