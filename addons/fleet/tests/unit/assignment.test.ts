/** Sürücü atamaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAssignmentInput } from '../../application/assignment.ts'

const VALID = { vehicleId: 'kayit-1', driverId: 'kayit-1', startsOn: '2026-01-31', startKm: 3, endsOn: '2026-01-31', endKm: 3, note: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readAssignmentInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Sürücü ataması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'driverId', 'startsOn', 'startKm']))
  })
})
