import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { InfrastructureError, MissingCompanyContextError } from '@atlas/kernel'
import { TableGateway } from '../src/index.ts'
import { createTestDatabase } from './helpers.ts'

type Item = { id: string; company_id?: string; name: string }

describe('TableGateway (Scoped Repository tabanı)', () => {
  let env: Awaited<ReturnType<typeof createTestDatabase>>
  let items: TableGateway<Item>

  beforeEach(async () => {
    env = await createTestDatabase()
    await env.db.writer.exec(
      `CREATE TABLE test_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, name TEXT NOT NULL);
       CREATE INDEX test_items_company_idx ON test_items (company_id);`
    )
    items = new TableGateway<Item>({ table: 'test_items', scope: 'company', tx: env.tx, context: env.context })
  })
  afterEach(async () => env.cleanup())

  const asCompany = <T>(companyId: string, fn: () => Promise<T> | T) => env.context.run({ companyId }, fn)

  it('yazmada company_id bağlamdan atanır, okumada filtrelenir: A, B’nin satırını göremez', async () => {
    await asCompany('A', () => env.tx.transaction(() => items.insert({ id: '1', name: 'A-kalem' })))
    await asCompany('B', () => env.tx.transaction(() => items.insert({ id: '2', name: 'B-kalem' })))
    await asCompany('A', async () => {
      expect((await items.find()).map((r) => r.id)).toEqual(['1'])
      expect(await items.findOne({ id: '2' })).toBeUndefined()
      expect(await items.count()).toBe(1)
    })
    // A bağlamında B'nin satırını güncellemek/silmek etkisizdir
    await asCompany('A', () =>
      env.tx.transaction(async () => {
        expect(await items.update({ id: '2' }, { name: 'ele geçirildi' })).toBe(0)
        expect(await items.delete({ id: '2' })).toBe(0)
      })
    )
    await asCompany('B', async () => expect((await items.findOne({ id: '2' }))?.name).toBe('B-kalem'))
  })

  it('bağlamsız erişim, başka şirkete yazma, company_id filtresi/güncellemesi reddedilir', async () => {
    await expect(env.context.run({}, () => items.find())).rejects.toThrow(MissingCompanyContextError)
    await asCompany('A', async () => {
      await expect(env.tx.transaction(() => items.insert({ id: '1', company_id: 'B', name: 'x' }))).rejects.toThrow(
        InfrastructureError
      )
      await expect(items.find({ company_id: 'B' })).rejects.toThrow(/bağlamdan gelir/)
      await env.tx.transaction(() => items.insert({ id: '1', name: 'x' }))
      await expect(env.tx.transaction(() => items.update({ id: '1' }, { company_id: 'B' }))).rejects.toThrow(
        /güncellenemez/
      )
    })
  })

  it('UoW dışında yazma reddedilir', async () => {
    await asCompany('A', async () => {
      await expect(items.insert({ id: '1', name: 'x' })).rejects.toThrow(/Unit of Work/)
    })
  })

  it('select: süzgeç, Türkçe önek, sıralama ve sayfa; başka şirketin satırı koşulla da açılmaz', async () => {
    const names = ['Zeytin', 'Çelik', 'ışık', 'IŞIN', 'İnci', 'inci 2', 'Cam', 'Şeker', 'Su', 'a*b', 'ab']
    await asCompany('A', () =>
      env.tx.transaction(async () => {
        for (const [i, name] of names.entries()) await items.insert({ id: String(i), name })
      })
    )
    await asCompany('B', () => env.tx.transaction(() => items.insert({ id: 'b', name: 'İnci B' })))
    await asCompany('A', async () => {
      const list = async (q: Parameters<typeof items.select>[0]) => (await items.select({ orderBy: [['name', 'asc', 'text']], ...q })).map((r) => r.name)
      expect(await list({})).toEqual(['a*b', 'ab', 'Cam', 'Çelik', 'ışık', 'IŞIN', 'İnci', 'inci 2', 'Su', 'Şeker', 'Zeytin'])
      expect(await list({ limit: 2, offset: 2 })).toEqual(['Cam', 'Çelik'])
      expect(await list({ where: { name: { startsWith: 'IŞI' } } })).toEqual(['ışık', 'IŞIN'])
      expect(await list({ where: { name: { startsWith: 'inci' } } })).toEqual(['İnci', 'inci 2'])
      expect(await list({ where: { name: { startsWith: 'a*' } } })).toEqual(['a*b'])
      expect(await list({ where: { id: { in: ['0', '6', 'b'] } } })).toEqual(['Cam', 'Zeytin'])
      expect(await list({ where: { id: { in: [] } } })).toEqual([])
      expect(await list({ anyOf: [[{ id: '0' }, { name: { startsWith: 's' } }]] })).toEqual(['Su', 'Zeytin'])
      expect(await list({ anyOf: [[]] })).toEqual([])
      expect(await list({ where: { id: { notIn: names.map((_, i) => String(i)).slice(1) } } })).toEqual(['Zeytin'])
      expect(await list({ where: { id: { from: '8', before: '9' } } })).toEqual(['Su'])
      expect(await items.total({ where: { id: { not: '0' } }, anyOf: [[{}, { id: '1' }]], limit: 2 })).toBe(10)
      await expect(items.select({ where: { company_id: 'B' } })).rejects.toThrow(/bağlamdan gelir/)
      await expect(items.select({ anyOf: [[{ company_id: 'B' }]] })).rejects.toThrow(/bağlamdan gelir/)
    })
  })
})
