import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BaseModel } from '@adonisjs/lucid/orm'
import { ConcurrencyError, InfrastructureError, MissingCompanyContextError, NotFoundError } from '@atlas/kernel'
import { ScopedModelAdapter } from '../src/index.ts'
import { createTestDatabase } from './helpers.ts'

class Order extends BaseModel {
  declare id: string
  declare companyId: string
  declare status: string
  declare version: number
}
Order.table = 'test_orders'
Order.selfAssignPrimaryKey = true
Order.boot()
for (const name of ['id', 'companyId', 'status', 'version']) Order.$addColumn(name, name === 'id' ? { isPrimary: true } : {})

class Currency extends BaseModel {
  declare code: string
}
Currency.table = 'test_currencies'
Currency.primaryKey = 'code'
Currency.selfAssignPrimaryKey = true
Currency.boot()
Currency.$addColumn('code', { isPrimary: true })

describe('ScopedModelAdapter (Lucid modelleri, PDF 7.6 ve 7.7)', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>>
  let adapter: ScopedModelAdapter

  beforeEach(async () => {
    env = await createTestDatabase()
    await env.db.writer.exec(
      `CREATE TABLE test_orders (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
       CREATE INDEX test_orders_company_idx ON test_orders (company_id, id);
       CREATE TABLE test_currencies (code TEXT PRIMARY KEY);`
    )
    adapter = new ScopedModelAdapter({ database: env.db, tx: env.tx, context: env.context })
    adapter.bind(Order, 'company')
    adapter.bind(Currency, 'global')
  })
  afterEach(async () => env.cleanup())

  const as = <T>(companyId: string, fn: () => Promise<T>) => env.context.run({ companyId }, fn)
  const write = <T>(companyId: string, fn: () => Promise<T>) => as(companyId, () => env.tx.transaction(fn))

  it('insert company_id ve version’ı bağlamdan atar; sorgular şirkete göre filtrelenir', async () => {
    await write('A', () => Order.create({ id: 'o1', status: 'draft' }))
    await write('B', () => Order.create({ id: 'o2', status: 'draft' }))
    const rows = await env.db.reader().all('SELECT id, company_id, version FROM test_orders ORDER BY id')
    expect(rows).toEqual([
      { id: 'o1', company_id: 'A', version: 1 },
      { id: 'o2', company_id: 'B', version: 1 },
    ])
    await as('A', async () => {
      expect((await Order.all()).map((o) => o.id)).toEqual(['o1'])
      expect(await Order.find('o2')).toBeNull()
      expect(await Order.query().where('id', 'o2').first()).toBeNull()
    })
  })

  it('başka şirketin satırı güncellenemez ve silinemez; company_id değiştirilemez', async () => {
    await write('A', () => Order.create({ id: 'o1', status: 'draft' }))
    const order = await as('A', () => Order.findOrFail('o1'))
    await expect(write('B', () => order.merge({ status: 'ele geçirildi' }).save())).rejects.toBeInstanceOf(NotFoundError)
    await expect(write('B', () => order.delete())).rejects.toBeInstanceOf(NotFoundError)
    await expect(write('A', () => order.merge({ companyId: 'B' }).save())).rejects.toBeInstanceOf(InfrastructureError)
    await expect(write('A', () => Order.create({ id: 'o9', companyId: 'B', status: 'x' }))).rejects.toBeInstanceOf(InfrastructureError)
    expect(await env.db.reader().all('SELECT company_id, status FROM test_orders')).toEqual([{ company_id: 'A', status: 'draft' }])
  })

  it('version ile optimistic concurrency: eski kopyayı kaydeden ConcurrencyError alır', async () => {
    await write('A', () => Order.create({ id: 'o1', status: 'draft' }))
    const first = await as('A', () => Order.findOrFail('o1'))
    const second = await as('A', () => Order.findOrFail('o1'))
    await write('A', () => first.merge({ status: 'confirmed' }).save())
    expect(first.version).toBe(2)
    await expect(write('A', () => second.merge({ status: 'cancelled' }).save())).rejects.toBeInstanceOf(ConcurrencyError)
    expect(await env.db.reader().get('SELECT status, version FROM test_orders')).toEqual({ status: 'confirmed', version: 2 })
  })

  it('yazma yalnızca UoW içinde; okuma UoW içinde aynı transaction’ı görür', async () => {
    await expect(as('A', () => Order.create({ id: 'o1', status: 'x' }))).rejects.toThrow(/Unit of Work/)
    await write('A', async () => {
      await Order.create({ id: 'o1', status: 'x' })
      expect(await Order.find('o1')).not.toBeNull()
      expect(await env.db.reader().get('SELECT COUNT(*) AS n FROM test_orders')).toEqual({ n: 0 })
    })
  })

  it('bağlamsız sorgu reddedilir; global model filtrelenmez; bağlanmamış model kullanılamaz', async () => {
    expect(() => env.context.run({}, () => Order.query())).toThrow(MissingCompanyContextError)
    await env.context.run({}, () => env.tx.transaction(() => Currency.create({ code: 'TRY' })))
    expect((await env.context.run({}, () => Currency.all())).map((c) => c.code)).toEqual(['TRY'])
    class Loose extends BaseModel {}
    Loose.table = 'test_orders'
    Loose.boot()
    expect(() => adapter.query(Loose)).toThrow(/bağlanmamış/)
  })

  it('company kapsamlı model company_id kolonunu tanımlamalı', () => {
    class NoCompany extends BaseModel {
      declare id: string
    }
    NoCompany.table = 'test_orders'
    NoCompany.boot()
    NoCompany.$addColumn('id', { isPrimary: true })
    expect(() => adapter.bind(NoCompany, 'company')).toThrow(/company_id/)
  })
})
