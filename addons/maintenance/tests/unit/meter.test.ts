/** Sayaçlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMeterInput } from '../../application/meter.ts'

const VALID = { equipmentId: 'kayit-1', name: 'Örnek ad', unit: 'hour', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMeterInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Sayaç girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['equipmentId', 'name', 'unit']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, unit: 'listede-yok!' }).issues.map((i) => i.path)).toContain('unit')
  })
})
