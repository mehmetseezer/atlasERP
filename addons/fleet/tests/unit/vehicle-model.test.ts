/** Araç markaları ve modelleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readVehicleModelInput } from '../../application/vehicle-model.ts'

const VALID = { brand: 'Örnek marka', name: 'Örnek model', body: 'car', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readVehicleModelInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Araç modeli girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['brand', 'name', 'body']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, body: 'listede-yok!' }).issues.map((i) => i.path)).toContain('body')
  })
})
