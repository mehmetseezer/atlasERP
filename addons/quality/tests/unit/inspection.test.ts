/** Muayeneler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readInspectionInput } from '../../application/inspection.ts'
import { InspectionMachine } from '../../contracts/index.ts'

const VALID = { planId: 'kayit-1', variantId: 'kayit-1', lotNo: 'Örnek lot no', qtyReceived: '12,5', supplierId: 'kayit-1', warehouseId: 'Örnek depo', inspectorId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readInspectionInput(r)
  return { value, issues: r.issues }
}

describe('quality · Muayene girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['planId', 'variantId', 'qtyReceived']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, qtyReceived: '12,5' }).value.qtyReceived).toBe('12.5')
    expect(read({ ...VALID, qtyReceived: 'abc' }).issues.map((i) => i.path)).toContain('qtyReceived')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = InspectionMachine.states.map((s) => s.id) as string[]
    expect(InspectionMachine.initial).toBe(ids[0])
    for (const t of InspectionMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
