/** Depo, lokasyon ve ayar girdilerinin doğrulaması. */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readWarehouseInput } from '../../application/warehouses.ts'
import { readLocationInput } from '../../application/locations.ts'
import { readSettingsInput } from '../../application/settings.ts'

const issuesOf = <T>(fn: (r: InputReader) => T, input: unknown) => {
  const r = new InputReader(input)
  const value = fn(r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('stock · depo girdisi', () => {
  it('varsayılanlar: ana depo, etkin; adım verilmezse stok ayarına bırakılır', () => {
    const { value, paths } = issuesOf(readWarehouseInput, { code: 'mrk', name: 'Merkez' })
    expect(paths).toEqual([])
    expect(value).toMatchObject({ code: 'MRK', type: 'main', isActive: true })
    expect(value).not.toHaveProperty('deliverySteps')
  })

  it('bilinmeyen tür, dört adım ve ayrılmış kod reddedilir', () => {
    expect(issuesOf(readWarehouseInput, { code: 'A', name: 'A', type: 'cold' }).paths).toContain('type')
    expect(issuesOf(readWarehouseInput, { code: 'A', name: 'A', deliverySteps: 4 }).paths).toContain('deliverySteps')
    expect(issuesOf(readWarehouseInput, { code: 'SANAL', name: 'A' }).paths).toContain('code')
    expect(issuesOf(readWarehouseInput, { code: 'A/B', name: 'A' }).paths).toContain('code')
  })
})

describe('stock · lokasyon girdisi', () => {
  it('kullanıcı yalnızca iç, karantina ve transit lokasyon açar', () => {
    const base = { warehouseId: '01J0000000000000000000000A', code: 'a-01', name: 'Raf A' }
    expect(issuesOf(readLocationInput, { ...base, usage: 'internal' }).paths).toEqual([])
    expect(issuesOf(readLocationInput, { ...base, usage: 'internal' }).value.code).toBe('A-01')
    expect(issuesOf(readLocationInput, { ...base, usage: 'customer' }).paths).toContain('usage')
    expect(issuesOf(readLocationInput, { ...base, usage: 'internal', barcode: 'A B' }).paths).toContain('barcode')
  })
})

describe('stock · ayarlar', () => {
  it('LIFO ve standart maliyet seçilemez; negatif stok varsayılan kapalı', () => {
    const ok = issuesOf(readSettingsInput, { version: 0 })
    expect(ok.paths).toEqual([])
    expect(ok.value).toMatchObject({ negativeStock: false, defaultCostMethod: 'average', countFreeze: true })
    expect(issuesOf(readSettingsInput, { version: 0, defaultCostMethod: 'lifo' }).paths).toContain('defaultCostMethod')
    expect(issuesOf(readSettingsInput, { version: 0, defaultCostMethod: 'standard' }).paths).toContain('defaultCostMethod')
  })
})
