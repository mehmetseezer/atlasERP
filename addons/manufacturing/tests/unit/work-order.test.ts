/** İş emirleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readWorkOrderInput } from '../../application/work-order.ts'
import { WorkOrderMachine } from '../../contracts/index.ts'

const VALID = { variantId: 'kayit-1', bomId: 'kayit-1', routingId: 'kayit-1', qtyPlanned: '12,5', warehouseId: 'kayit-1', plannedStart: '2026-01-31', plannedEnd: '2026-01-31', lotNo: 'Örnek mamul lotu', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readWorkOrderInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · İş emri girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['variantId', 'qtyPlanned', 'warehouseId']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, qtyPlanned: '12,5' }).value.qtyPlanned).toBe('12.5')
    expect(read({ ...VALID, qtyPlanned: 'abc' }).issues.map((i) => i.path)).toContain('qtyPlanned')
  })

  it('sıfır miktarı ve başlangıçtan önceki termini reddeder', () => {
    expect(read({ ...VALID, qtyPlanned: '0' }).issues.map((i) => i.path)).toContain('qtyPlanned')
    expect(read({ ...VALID, plannedEnd: '2026-01-30' }).issues.map((i) => i.path)).toContain('plannedEnd')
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
