/** Puanlama kuralları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readScoringRuleInput } from '../../application/scoring-rule.ts'

const VALID = { name: 'Örnek ad', criterion: 'source', sourceId: 'kayit-1', industry: 'manufacturing', companySize: 'micro', minActivities: 3, points: 3, active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readScoringRuleInput(r)
  return { value, issues: r.issues }
}

describe('crm · Puanlama kuralı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'criterion', 'points']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, criterion: 'listede-yok!' }).issues.map((i) => i.path)).toContain('criterion')
  })
})
