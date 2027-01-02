/** Araçlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readVehicleInput } from '../../application/vehicle.ts'
import { VehicleMachine } from '../../contracts/index.ts'

const VALID = { plate: 'A-01', modelId: 'kayit-1', year: 1950, capacityKg: 3, fuelType: 'diesel', usage: 'private', vin: 'Örnek şasi no', engineNo: 'Örnek motor no', registrationNo: 'Örnek ruhsat seri no', registeredOn: '2026-01-31', ownership: 'owned', lessorId: 'Örnek kiralayan cari', contractStart: '2026-01-31', contractEnd: '2026-01-31', monthlyRent: '12,5', assetId: 'Örnek sabit kıymet', departmentId: 'Örnek departman', managerId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readVehicleInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Araç girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['plate', 'modelId', 'fuelType', 'usage', 'ownership']))
  })

  it('plakayı boşluksuz ve büyük harfle saklar; harf ve rakam içermeyeni reddeder', () => {
    expect(read({ ...VALID, plate: '34 abc-01' }).value.plate).toBe('34ABC01')
    expect(read({ ...VALID, plate: '--' }).issues.map((i) => i.path)).toContain('plate')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, fuelType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('fuelType')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = VehicleMachine.states.map((s) => s.id) as string[]
    expect(VehicleMachine.initial).toBe(ids[0])
    for (const t of VehicleMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
