/** Kilometre taşları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMilestoneInput } from '../../application/milestone.ts'
import { MilestoneMachine } from '../../contracts/index.ts'

const VALID = { projectId: 'kayit-1', name: 'Örnek kilometre taşı', dueDate: '2026-01-31', amount: '12,5', taskId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMilestoneInput(r)
  return { value, issues: r.issues }
}

describe('project · Kilometre taşı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['projectId', 'name']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = MilestoneMachine.states.map((s) => s.id) as string[]
    expect(MilestoneMachine.initial).toBe(ids[0])
    for (const t of MilestoneMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
