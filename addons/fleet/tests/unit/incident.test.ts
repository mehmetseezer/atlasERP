/** Hasar ve cezalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readIncidentInput } from '../../application/incident.ts'

const VALID = { vehicleId: 'kayit-1', type: 'accident', occurredOn: '2026-01-31', driverId: 'kayit-1', amount: '12,5', referenceNo: 'Örnek tutanak no', dueOn: '2026-01-31', chargedToDriver: true, location: 'Örnek yer', description: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readIncidentInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Hasar ve ceza girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'type', 'occurredOn']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, type: 'listede-yok!' }).issues.map((i) => i.path)).toContain('type')
  })
})
