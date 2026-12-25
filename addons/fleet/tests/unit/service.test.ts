/** Servisler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readServiceInput } from '../../application/service.ts'

const VALID = { vehicleId: 'kayit-1', typeId: 'kayit-1', doneOn: '2026-01-31', odometer: 3, vendorId: 'Örnek servis carisi', cost: '12,5', description: 'Örnek yapılan iş', nextDueKm: 3, nextDueOn: '2026-01-31' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readServiceInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Servis kaydı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'typeId', 'doneOn']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, cost: '12,5' }).value.cost).toBe('12.5')
    expect(read({ ...VALID, cost: 'abc' }).issues.map((i) => i.path)).toContain('cost')
  })
})
