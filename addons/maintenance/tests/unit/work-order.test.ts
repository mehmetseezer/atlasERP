/** Bakım iş emirleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readWorkOrderInput } from '../../application/work-order.ts'
import { WorkOrderMachine } from '../../contracts/index.ts'

const VALID = { subject: 'Örnek konu', equipmentId: 'kayit-1', type: 'preventive', priority: 'low', failureCodeId: 'kayit-1', teamId: 'kayit-1', technicianId: 'kayit-1', plannedStart: '2026-01-31', plannedEnd: '2026-01-31', estimatedMinutes: 3, checklistId: 'kayit-1', stopsEquipment: true, description: 'Örnek yapılacak iş' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readWorkOrderInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Bakım iş emri girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['subject', 'equipmentId', 'type', 'priority']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, type: 'listede-yok!' }).issues.map((i) => i.path)).toContain('type')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = WorkOrderMachine.states.map((s) => s.id) as string[]
    expect(WorkOrderMachine.initial).toBe(ids[0])
    for (const t of WorkOrderMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
