/** Segmentler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSegmentInput } from '../../application/segment.ts'

const VALID = { name: 'Örnek ad', description: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readSegmentInput(r)
  return { value, issues: r.issues }
}

describe('contacts · Segment girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name']))
  })
})
