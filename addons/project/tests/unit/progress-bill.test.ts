/** Hakedişler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readProgressBillInput } from '../../application/progress-bill.ts'
import { ProgressBillMachine } from '../../contracts/index.ts'

const VALID = { projectId: 'kayit-1', periodEnd: '2026-01-31', progressPercent: '12,5', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readProgressBillInput(r)
  return { value, issues: r.issues }
}

describe('project · Hakediş girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['projectId', 'periodEnd', 'progressPercent']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, progressPercent: '12,5' }).value.progressPercent).toBe('12.5')
    expect(read({ ...VALID, progressPercent: 'abc' }).issues.map((i) => i.path)).toContain('progressPercent')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, progressPercent: '101' }).issues.map((i) => i.path)).toContain('progressPercent')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ProgressBillMachine.states.map((s) => s.id) as string[]
    expect(ProgressBillMachine.initial).toBe(ids[0])
    for (const t of ProgressBillMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
