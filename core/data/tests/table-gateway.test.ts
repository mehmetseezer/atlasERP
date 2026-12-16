import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { InfrastructureError, MissingCompanyContextError } from '@atlas/kernel'
import { TableGateway } from '../src/index.ts'
import { createTestDatabase } from './helpers.ts'

type Item = { id: string; company_id?: string; name: string }

describe('TableGateway (Scoped Repository tabanı)', () => {
  let env: ReturnType<typeof createTestDatabase>
  let items: TableGateway<Item>

  beforeEach(() => {
    env = createTestDatabase()
    env.db.writer.exec(
      `CREATE TABLE test_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, name TEXT NOT NULL);
       CREATE INDEX test_items_company_idx ON test_items (company_id);`
    )
    items = new TableGateway<Item>({ table: 'test_items', scope: 'company', tx: env.tx, context: env.context })
  })
  afterEach(() => env.cleanup())

  const asCompany = <T>(companyId: string, fn: () => Promise<T> | T) => env.context.run({ companyId }, fn)

  it('yazmada company_id bağlamdan atanır, okumada filtrelenir: A, B’nin satırını göremez', async () => {
    await asCompany('A', () => env.tx.transaction(() => items.insert({ id: '1', name: 'A-kalem' })))
    await asCompany('B', () => env.tx.transaction(() => items.insert({ id: '2', name: 'B-kalem' })))
    await asCompany('A', () => {
      expect(items.find().map((r) => r.id)).toEqual(['1'])
      expect(items.findOne({ id: '2' })).toBeUndefined()
      expect(items.count()).toBe(1)
    })
    // A bağlamında B'nin satırını güncellemek/silmek etkisizdir
    await asCompany('A', () =>
      env.tx.transaction(() => {
        expect(items.update({ id: '2' }, { name: 'ele geçirildi' })).toBe(0)
        expect(items.delete({ id: '2' })).toBe(0)
      })
    )
    await asCompany('B', () => expect(items.findOne({ id: '2' })?.name).toBe('B-kalem'))
  })

  it('bağlamsız erişim, başka şirkete yazma, company_id filtresi/güncellemesi reddedilir', async () => {
    expect(() => env.context.run({}, () => items.find())).toThrow(MissingCompanyContextError)
    await asCompany('A', async () => {
      await expect(env.tx.transaction(() => items.insert({ id: '1', company_id: 'B', name: 'x' }))).rejects.toThrow(
        InfrastructureError
      )
      expect(() => items.find({ company_id: 'B' })).toThrow(/bağlamdan gelir/)
      await env.tx.transaction(() => items.insert({ id: '1', name: 'x' }))
      await expect(env.tx.transaction(() => items.update({ id: '1' }, { company_id: 'B' }))).rejects.toThrow(
        /güncellenemez/
      )
    })
  })

  it('UoW dışında yazma reddedilir', () => {
    asCompany('A', () => {
      expect(() => items.insert({ id: '1', name: 'x' })).toThrow(/Unit of Work/)
    })
  })
})
