import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConcurrencyError, InfrastructureError, NotFoundError } from '@atlas/kernel'
import { TableGateway } from '../src/index.ts'
import { createTestDatabase } from './helpers.ts'

type Order = { id: string; company_id?: string; status: string; version: number }

describe('Optimistic concurrency ve lockForUpdate (PDF 7.3, 11.3)', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>>
  let orders: TableGateway<Order>

  beforeEach(async () => {
    env = await createTestDatabase()
    await env.db.writer.exec(
      `CREATE TABLE test_orders (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
       CREATE INDEX test_orders_company_idx ON test_orders (company_id);`
    )
    orders = new TableGateway<Order>({ table: 'test_orders', scope: 'company', tx: env.tx, context: env.context })
    await asA(() => env.tx.transaction(() => orders.insert({ id: 'o1', status: 'draft', version: 1 })))
  })
  afterEach(async () => env.cleanup())

  const asA = <T>(fn: () => Promise<T> | T) => env.context.run({ companyId: 'A' }, fn)

  it('beklenen version tutarsa günceller ve version’ı artırır', async () => {
    const next = await asA(() => env.tx.transaction(() => orders.updateVersioned({ id: 'o1' }, 1, { status: 'confirmed' })))
    expect(next).toBe(2)
    await asA(async () => expect(await orders.findOne({ id: 'o1' })).toMatchObject({ status: 'confirmed', version: 2 }))
  })

  it('iki kullanıcı aynı version’dan güncellerse ikincisi ConcurrencyError alır, veri ezilmez', async () => {
    await asA(() => env.tx.transaction(() => orders.updateVersioned({ id: 'o1' }, 1, { status: 'confirmed' })))
    const stale = asA(() => env.tx.transaction(() => orders.updateVersioned({ id: 'o1' }, 1, { status: 'cancelled' })))
    await expect(stale).rejects.toBeInstanceOf(ConcurrencyError)
    await expect(stale).rejects.toMatchObject({ code: 'CONCURRENCY_CONFLICT', httpStatus: 409 })
    await asA(async () => expect(await orders.findOne({ id: 'o1' })).toMatchObject({ status: 'confirmed', version: 2 }))
  })

  it('kayıt yoksa veya başka şirketteyse NotFoundError; version elle değiştirilemez', async () => {
    await expect(asA(() => env.tx.transaction(() => orders.updateVersioned({ id: 'yok' }, 1, { status: 'x' })))).rejects.toBeInstanceOf(
      NotFoundError
    )
    await expect(
      env.context.run({ companyId: 'B' }, () => env.tx.transaction(() => orders.updateVersioned({ id: 'o1' }, 1, { status: 'x' })))
    ).rejects.toBeInstanceOf(NotFoundError)
    await expect(
      asA(() => env.tx.transaction(() => orders.updateVersioned({ id: 'o1' }, 1, { version: 9 } as Partial<Order>)))
    ).rejects.toBeInstanceOf(InfrastructureError)
  })

  it('lockForUpdate yalnızca yazma UoW’unda çalışır ve şirket kapsamını uygular', async () => {
    await expect(asA(async () => orders.lockForUpdate({ id: 'o1' }))).rejects.toBeInstanceOf(InfrastructureError)
    await asA(() =>
      env.tx.transaction(async () => {
        expect(await orders.lockForUpdate({ id: 'o1' })).toMatchObject({ id: 'o1', version: 1 })
      })
    )
    await env.context.run({ companyId: 'B' }, () => env.tx.transaction(async () => expect(await orders.lockForUpdate({ id: 'o1' })).toBeUndefined()))
  })
})
