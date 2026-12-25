/** Bakım planları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readPlanInput } from '../../application/plan.ts'
import { PlanMachine } from '../../contracts/index.ts'

const VALID = { name: 'Örnek ad', equipmentId: 'kayit-1', basis: 'calendar', intervalCount: 3, intervalUnit: 'day', nextDueOn: '2026-01-31', meterId: 'kayit-1', meterInterval: '12,5', nextDueMeter: '12,5', checklistId: 'kayit-1', teamId: 'kayit-1', technicianId: 'kayit-1', priority: 'low', estimatedMinutes: 3, stopsEquipment: true, notes: 'Örnek yapılacak iş' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readPlanInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Bakım planı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'equipmentId', 'basis', 'priority']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, basis: 'listede-yok!' }).issues.map((i) => i.path)).toContain('basis')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = PlanMachine.states.map((s) => s.id) as string[]
    expect(PlanMachine.initial).toBe(ids[0])
    for (const t of PlanMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
