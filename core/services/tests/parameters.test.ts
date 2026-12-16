import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { ParameterStore } from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let context: ExecutionContext
let store: ParameterStore

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-params-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const clock = new FixedClock('2026-06-30T22:30:00.000Z') // İstanbul'da 1 Temmuz
  const ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  const tx = new TransactionManager({ database: db, context, ids })
  store = new ParameterStore({ tx, context })
  store.define('base', {
    key: 'base.vat.reduced-rate',
    type: 'ratio',
    label: 'İndirimli KDV oranı',
    defaults: [
      { from: '2023-07-10', value: { numerator: 10, denominator: 100 } },
      { from: '2020-01-01', value: { numerator: 8, denominator: 100 } },
    ],
  })
  store.define('base', { key: 'base.edoc.threshold', type: 'money', label: 'e-Fatura sınırı', perCompany: false })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const inCompany = <T>(c: string, fn: () => Promise<T>) => context.run({ companyId: c }, fn)

describe('ParameterStore', () => {
  it('varsayılanları belge tarihine göre çözer', async () => {
    expect(await inCompany('c1', () => store.get('base.vat.reduced-rate', '2023-07-09'))).toEqual({ numerator: 8, denominator: 100 })
    expect(await inCompany('c1', () => store.get('base.vat.reduced-rate', '2023-07-10'))).toEqual({ numerator: 10, denominator: 100 })
    expect(await inCompany('c1', () => store.get('base.vat.reduced-rate', '2019-12-31'))).toBeUndefined()
    await expect(inCompany('c1', () => store.require('base.vat.reduced-rate', '2019-12-31'))).rejects.toThrow(/geçerli değeri yok/)
  })

  it('şirket değeri platform değerinin, platform değeri varsayılanın önüne geçer; geçmiş korunur', async () => {
    await context.run({}, () => store.set('base.vat.reduced-rate', '2026-07-01', { numerator: 12, denominator: 100 }, { companyId: '', note: 'örnek' }))
    await inCompany('c2', () => store.set('base.vat.reduced-rate', '2026-08-01', { numerator: 15, denominator: 100 }))
    expect(await inCompany('c1', () => store.get('base.vat.reduced-rate'))).toEqual({ numerator: 12, denominator: 100 }) // bugün = 1 Temmuz (İstanbul)
    expect(await inCompany('c1', () => store.get('base.vat.reduced-rate', '2026-06-30'))).toEqual({ numerator: 10, denominator: 100 })
    expect(await inCompany('c2', () => store.get('base.vat.reduced-rate', '2026-07-15'))).toEqual({ numerator: 12, denominator: 100 })
    expect(await inCompany('c2', () => store.get('base.vat.reduced-rate', '2026-08-01'))).toEqual({ numerator: 15, denominator: 100 })
    const history = await inCompany('c2', () => store.history('base.vat.reduced-rate'))
    expect(history.map((h) => [h.source, h.from])).toEqual([
      ['default', '2020-01-01'],
      ['default', '2023-07-10'],
      ['platform', '2026-07-01'],
      ['company', '2026-08-01'],
    ])
  })

  it('tür ve kapsam doğrulanır', async () => {
    await expect(context.run({}, () => store.set('base.vat.reduced-rate', '2026-01-01', 0.1, { companyId: '' }))).rejects.toThrow(/oranı/)
    await expect(inCompany('c1', () => store.set('base.edoc.threshold', '2026-01-01', { amount: 300000000, currency: 'TRY' }))).rejects.toThrow(/platform/)
    await expect(context.run({}, () => store.set('base.edoc.threshold', '2026-02-30', { amount: 1, currency: 'TRY' }, { companyId: '' }))).rejects.toThrow(/tarih/)
    await context.run({}, () => store.set('base.edoc.threshold', '2026-01-01', { amount: 300000000, currency: 'TRY' }, { companyId: '' }))
    expect(await inCompany('c1', () => store.get('base.edoc.threshold', '2026-05-01'))).toEqual({ amount: 300000000, currency: 'TRY' })
    expect(() => store.define('sales', { key: 'base.x', type: 'integer', label: 'x' })).toThrow(/önek/)
    expect(() => store.define('sales', { key: 'sales.x', type: 'integer', label: 'x', defaults: [{ from: '2026-01-01', value: 1.5 }] })).toThrow(/tam sayı/)
  })
})
