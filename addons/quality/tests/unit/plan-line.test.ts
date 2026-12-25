/** Kontrol planları: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readPlanLines } from '../../application/plan-line.ts'
import { planProblems } from '../../domain/plan.ts'

const LINE = { name: 'Örnek özellik', kind: 'measure', unit: 'Örnek birim', nominal: '2', lowerLimit: '2', upperLimit: '2', choices: 'Örnek seçenekler', accepted: 'Örnek kabul edilen seçenekler', critical: true } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readPlanLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('quality · Kontrol planı satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.name', 'lines.1.kind']))
  })

  it('satırsız belge tam değildir', () => {
    expect(planProblems([])).toHaveLength(1)
    expect(planProblems([LINE])).toEqual([])
  })
})
