/** Seferler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTripInput } from '../../application/trip.ts'
import { TripMachine } from '../../contracts/index.ts'

const VALID = { source: 'own', vehicleId: 'kayit-1', driverId: 'kayit-1', carrierId: 'kayit-1', purchaseAmount: '12,5', carrierVehicleId: 'kayit-1', carrierDriverId: 'kayit-1', departsOn: '2026-01-31', returnsOn: '2026-01-31', managerId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTripInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Sefer girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['source', 'departsOn', 'managerId']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, source: 'listede-yok!' }).issues.map((i) => i.path)).toContain('source')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = TripMachine.states.map((s) => s.id) as string[]
    expect(TripMachine.initial).toBe(ids[0])
    for (const t of TripMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
