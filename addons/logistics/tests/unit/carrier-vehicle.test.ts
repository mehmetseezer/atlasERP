/** Dış araçlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCarrierVehicleInput } from '../../application/carrier-vehicle.ts'

const VALID = { plate: 'A-01', carrierId: 'kayit-1', ownership: 'own', ownerName: 'Örnek ruhsat sahibi', body: 'van', trailerPlate: 'Örnek dorse plakası', capacityKg: 3, active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCarrierVehicleInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Dış araç girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['plate', 'carrierId', 'ownership']))
  })

  it('plakayı boşluksuz ve büyük harfle saklar, harf ve rakam içermeyeni reddeder', () => {
    expect(read({ ...VALID, plate: '34 abc-01' }).value.plate).toBe('34ABC01')
    expect(read({ ...VALID, plate: ' - ' }).issues.map((i) => i.path)).toContain('plate')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, ownership: 'listede-yok!' }).issues.map((i) => i.path)).toContain('ownership')
  })
})
