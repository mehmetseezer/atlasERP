/** Yeniden değerlemeler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readRevaluationInput } from '../../application/revaluation.ts'
import { RevaluationMachine } from '../../contracts/index.ts'

const VALID = { period: '2026-12', rate: '27.83', classId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readRevaluationInput(r)
  return { value, issues: r.issues }
}

describe('assets · Yeniden değerleme girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['period', 'rate']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, rate: '12,5' }).value.rate).toBe('12.5')
    expect(read({ ...VALID, rate: '12,34567' }).issues.map((i) => i.path)).toContain('rate')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, rate: '0' }).issues.map((i) => i.path)).toContain('rate')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = RevaluationMachine.states.map((s) => s.id) as string[]
    expect(RevaluationMachine.initial).toBe(ids[0])
    for (const t of RevaluationMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
