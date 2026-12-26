/** Markalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readBrandInput } from '../../application/brand.ts'

const VALID = { name: 'Örnek ad', website: 'Örnek web sitesi', isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readBrandInput(r)
  return { value, issues: r.issues }
}

describe('product · Marka girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name']))
  })
})
