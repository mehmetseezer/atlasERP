/** Yakıt kartı ekstresi girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCardLineInput } from '../../application/card-line.ts'
import { CardLineMachine } from '../../contracts/index.ts'

const VALID = { plate: 'Örnek plaka', vehicleId: 'kayit-1', fueledOn: '2026-01-31', liters: '12,5', amount: '12,5', odometer: 3, station: 'Örnek istasyon', cardNo: 'Örnek yakıt kartı no', receiptNo: 'Örnek fiş no' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCardLineInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Yakıt kartı satırı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['plate', 'fueledOn', 'liters', 'amount']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, liters: '12,5' }).value.liters).toBe('12.5')
    expect(read({ ...VALID, liters: 'abc' }).issues.map((i) => i.path)).toContain('liters')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = CardLineMachine.states.map((s) => s.id) as string[]
    expect(CardLineMachine.initial).toBe(ids[0])
    for (const t of CardLineMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
