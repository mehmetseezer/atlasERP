import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { SequenceService, formatSequence, validatePattern } from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let tx: TransactionManager
let context: ExecutionContext
let clock: FixedClock
let seq: SequenceService

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-seq-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  clock = new FixedClock('2026-06-01T10:00:00.000Z')
  const ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  tx = new TransactionManager({ database: db, context, ids })
  seq = new SequenceService({ tx, context })
  seq.define('sales', { code: 'sales.order', pattern: 'SO-{YYYY}-{SEQ:5}' })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const inCompany = <T>(companyId: string, fn: () => Promise<T>) => context.run({ companyId, correlationId: 'c' }, fn)
const take = (companyId: string, code = 'sales.order', date?: string) =>
  inCompany(companyId, () => tx.transaction(() => seq.next(code, date ? { date } : {})))

describe('şablon', () => {
  it('belirteçleri biçimler', () => {
    expect(formatSequence('SO-{YYYY}-{SEQ:5}', { year: '2026', month: '03' }, 42)).toBe('SO-2026-00042')
    expect(formatSequence('{YY}{MM}/{SEQ}', { year: '2026', month: '03' }, 7)).toBe('2603/7')
  })

  it('geçersiz şablonları reddeder', () => {
    expect(() => validatePattern('SO-{YYYY}')).toThrow(/\{SEQ\}/)
    expect(() => validatePattern('{SEQ}-{SEQ}')).toThrow(/\{SEQ\}/)
    expect(() => validatePattern('{SEQ}-{DD}')).toThrow(/bilinmeyen/)
  })

  it('seri kodu modül önekiyle başlamalı ve tek tanımlanmalı', () => {
    expect(() => seq.define('stock', { code: 'sales.x', pattern: '{SEQ}' })).toThrow(/önek/)
    expect(() => seq.define('sales', { code: 'sales.order', pattern: '{SEQ}' })).toThrow(/zaten/)
  })
})

describe('SequenceService', () => {
  it('sırayla ve boşluksuz numara verir, önizleme sayacı artırmaz', async () => {
    expect(await take('c1')).toBe('SO-2026-00001')
    expect(await inCompany('c1', () => seq.preview('sales.order'))).toBe('SO-2026-00002')
    expect(await take('c1')).toBe('SO-2026-00002')
  })

  it('transaction geri alınırsa numara da geri alınır', async () => {
    await take('c1')
    await expect(
      inCompany('c1', () =>
        tx.transaction(async () => {
          await seq.next('sales.order')
          throw new Error('iptal')
        })
      )
    ).rejects.toThrow('iptal')
    expect(await take('c1')).toBe('SO-2026-00002')
  })

  it('şirketler birbirinden bağımsız sayılır', async () => {
    await take('c1')
    await take('c1')
    expect(await take('c2')).toBe('SO-2026-00001')
  })

  it('yıllık seri yeni yılda sıfırlanır, belge tarihi esas alınır', async () => {
    await take('c1', 'sales.order', '2026-12-31')
    expect(await take('c1', 'sales.order', '2027-01-02')).toBe('SO-2027-00001')
    expect(await take('c1', 'sales.order', '2026-11-01')).toBe('SO-2026-00002')
  })

  it('dönem İstanbul saatine göre hesaplanır', async () => {
    seq.define('finance', { code: 'finance.invoice', pattern: 'F{YYYY}{MM}{SEQ:3}', reset: 'monthly' })
    clock = new FixedClock('2026-12-31T22:30:00.000Z') // İstanbul'da 1 Ocak 2027 01:30
    const ctx = new ExecutionContext({ clock, ids: new UlidGenerator(clock) })
    const tx2 = new TransactionManager({ database: db, context: ctx, ids: new UlidGenerator(clock) })
    const s2 = new SequenceService({ tx: tx2, context: ctx })
    s2.define('finance', { code: 'finance.invoice', pattern: 'F{YYYY}{MM}{SEQ:3}', reset: 'monthly' })
    const n = await ctx.run({ companyId: 'c1', correlationId: 'c' }, () => tx2.transaction(() => s2.next('finance.invoice')))
    expect(n).toBe('F202701001')
  })

  it('şirkete özel şablon uygulanır', async () => {
    await inCompany('c1', () => tx.transaction(() => seq.setOverride('c1', 'sales.order', 'SIP{YY}-{SEQ:4}', 'never')))
    expect(await take('c1')).toBe('SIP26-0001')
    expect(await take('c2')).toBe('SO-2026-00001')
  })

  it('transaction dışında ve tanımsız seride hata verir', async () => {
    await expect(inCompany('c1', () => seq.next('sales.order'))).rejects.toThrow(/transaction/)
    await expect(take('c1', 'sales.missing')).rejects.toThrow(/tanımlı değil/)
  })

  it('modül geri alınınca serileri kalkar', () => {
    seq.removeOwner('sales')
    expect(seq.definitions()).toEqual([])
  })
})
