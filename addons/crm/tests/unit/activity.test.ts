/** Aktiviteler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readActivityInput } from '../../application/activity.ts'
import { ActivityMachine } from '../../contracts/index.ts'

const VALID = { kind: 'call', subject: 'Örnek konu', dueOn: '2026-01-31', ownerId: 'kayit-1', opportunityId: 'kayit-1', leadId: 'kayit-1', durationMin: 3, outcome: 'Örnek sonuç' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readActivityInput(r)
  return { value, issues: r.issues }
}

describe('crm · Aktivite girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['kind', 'subject', 'dueOn']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ActivityMachine.states.map((s) => s.id) as string[]
    expect(ActivityMachine.initial).toBe(ids[0])
    for (const t of ActivityMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
