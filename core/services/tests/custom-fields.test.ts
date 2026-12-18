import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExecutionContext, FixedClock, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { ValidationError } from '@atlas/kernel'
import { CustomFieldService, formatDecimal, parseDecimal } from '../src/index.ts'

let dir: string
let db: SqliteDatabaseManager
let context: ExecutionContext
let service: CustomFieldService

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-cf-'))
  db = new SqliteDatabaseManager({ filename: join(dir, 'atlas.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  const clock = new FixedClock('2026-12-18T09:00:00.000Z')
  const ids = new UlidGenerator(clock)
  context = new ExecutionContext({ clock, ids })
  const tx = new TransactionManager({ database: db, context, ids })
  service = new CustomFieldService({ tx, context, ids })
  service.declareTarget('contacts', { type: 'contacts.partner', label: 'Cari' })
})

afterEach(async () => {
  await db.close()
  rmSync(dir, { recursive: true, force: true })
})

const inCompany = <T>(c: string, fn: () => Promise<T>) => context.run({ companyId: c }, fn)

async function issuesOf(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p
  } catch (error) {
    if (error instanceof ValidationError) return Object.fromEntries(error.issues.map((i) => [i.path, i.message]))
    throw error
  }
  throw new Error('hata bekleniyordu')
}

describe('CustomFieldService', () => {
  it('hedef modül önekiyle bildirilir', () => {
    expect(() => service.declareTarget('sales', { type: 'contacts.order', label: 'X' })).toThrow(/modül önekiyle/)
    expect(service.targets()).toEqual([{ type: 'contacts.partner', label: 'Cari' }])
  })

  it('tanımı doğrular; kod tekil ve sonradan değişmez', async () => {
    const bad = await issuesOf(
      service.save('c1', { resourceType: 'contacts.x', code: '1kod', label: '', type: 'select', options: [] })
    )
    expect(Object.keys(bad).sort()).toEqual(['code', 'label', 'options', 'resourceType'])
    const def = await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'sektor',
      label: 'Sektör',
      type: 'text',
    })
    expect(def).toMatchObject({ code: 'sektor', maxLength: 255, active: true, version: 1 })
    expect(
      await issuesOf(
        service.save('c1', { resourceType: 'contacts.partner', code: 'sektor', label: 'İkinci', type: 'text' })
      )
    ).toEqual({
      code: 'bu kayıt türünde aynı kodlu alan var',
    })
    // Başka şirket aynı kodu kullanabilir
    await service.save('c2', { resourceType: 'contacts.partner', code: 'sektor', label: 'Sektör', type: 'text' })
    expect(
      await issuesOf(
        service.save('c1', {
          id: def.id,
          resourceType: 'contacts.partner',
          code: 'sektor2',
          label: 'Sektör',
          type: 'text',
        })
      )
    ).toEqual({ code: 'alan kodu sonradan değiştirilemez' })
  })

  it('tipli değerleri yazar, okur ve zorunluluğu denetler', async () => {
    await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'calisan',
      label: 'Çalışan sayısı',
      type: 'integer',
      min: 1,
      required: true,
    })
    await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'ciro',
      label: 'Yıllık ciro',
      type: 'decimal',
      scale: 2,
    })
    await service.save('c1', { resourceType: 'contacts.partner', code: 'kurulus', label: 'Kuruluş', type: 'date' })
    await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'ihracatci',
      label: 'İhracatçı',
      type: 'boolean',
    })
    await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'kanal',
      label: 'Kanal',
      type: 'multiselect',
      options: [
        { value: 'bayi', label: 'Bayi' },
        { value: 'online', label: 'Online' },
        { value: 'magaza', label: 'Mağaza' },
      ],
    })
    const missing = await issuesOf(
      inCompany('c1', () => service.set('contacts.partner', 'p1', { ciro: 'abc' }, { complete: true }))
    )
    expect(missing).toEqual({ 'custom.calisan': 'zorunlu', 'custom.ciro': 'en çok 2 ondalık basamaklı sayı olmalı' })

    const saved = await inCompany('c1', () =>
      service.set(
        'contacts.partner',
        'p1',
        {
          calisan: '42',
          ciro: '1.250.000,5',
          kurulus: '2001-02-03',
          ihracatci: 'true',
          kanal: ['online', 'bayi', 'online'],
        },
        { complete: true }
      )
    )
    expect(saved).toEqual({
      calisan: 42,
      ciro: '1250000.50',
      kurulus: '2001-02-03',
      ihracatci: true,
      kanal: ['bayi', 'online'],
    })

    // Kısmi güncelleme yalnızca verilen alanı değiştirir; boş değer temizler
    const partial = await inCompany('c1', () =>
      service.set('contacts.partner', 'p1', { kanal: [], ihracatci: 'false' })
    )
    expect(partial).toEqual({ calisan: 42, ciro: '1250000.50', kurulus: '2001-02-03', ihracatci: false })

    // Şirket kapsamı: c2 aynı kaydı göremez
    expect(await inCompany('c2', () => service.values('contacts.partner', 'p1'))).toEqual({})
    expect(await service.usage('c1', (await service.list('c1')).find((d) => d.code === 'calisan')!.id)).toBe(1)

    await inCompany('c1', () => service.remove('contacts.partner', 'p1'))
    expect(await inCompany('c1', () => service.values('contacts.partner', 'p1'))).toEqual({})
  })

  it('kullanılan alanın türü ve kullanılan seçenek değiştirilemez; filtrelenebilir alanda arar', async () => {
    const def = await service.save('c1', {
      resourceType: 'contacts.partner',
      code: 'segment',
      label: 'Segment',
      type: 'select',
      filterable: true,
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    })
    await inCompany('c1', () => service.set('contacts.partner', 'p1', { segment: 'a' }))
    await inCompany('c1', () => service.set('contacts.partner', 'p2', { segment: 'b' }))
    expect(await inCompany('c1', () => service.search('contacts.partner', 'segment', 'a'))).toEqual(['p1'])
    const change = await issuesOf(
      service.save('c1', {
        id: def.id,
        resourceType: 'contacts.partner',
        code: 'segment',
        label: 'Segment',
        type: 'text',
      })
    )
    expect(change.type).toMatch(/türü değiştirilemez/)
    const option = await issuesOf(
      service.save('c1', {
        id: def.id,
        resourceType: 'contacts.partner',
        code: 'segment',
        label: 'Segment',
        type: 'select',
        options: [{ value: 'a', label: 'A' }],
      })
    )
    expect(option).toEqual({ options: 'kullanımda olan seçenekler kaldırılamaz: b' })
    // Pasif alan forma gelmez, değeri okunmaya devam eder
    await service.save('c1', { ...def, id: def.id, active: false, options: [...def.options] })
    expect(await inCompany('c1', () => service.access().definitions('contacts.partner'))).toEqual([])
  })

  it('ondalık çevrimi float kullanmaz', () => {
    expect(parseDecimal('12,5', 2)).toBe(1250)
    expect(parseDecimal('-0.07', 2)).toBe(-7)
    expect(parseDecimal('1.234', 2)).toBeUndefined()
    expect(formatDecimal(-7, 2)).toBe('-0.07')
    expect(formatDecimal(5, 0)).toBe('5')
  })
})
