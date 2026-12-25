/** Vardiya sayımı (iş kuralı 6). */
import { describe, expect, it } from 'vitest'
import { countShift, exceeds } from '../../domain/shift.ts'

describe('pos · vardiya sayımı', () => {
  it('beklenen nakit açılış, nakit satış, iade ve kasa hareketlerinden bulunur', () => {
    const count = countShift(
      '100.00',
      [
        { kind: 'sale', method: 'cash', amount: '250.50' },
        { kind: 'sale', method: 'card', amount: '80.00' },
        { kind: 'gift_card', method: 'cash', amount: '50.00' },
        { kind: 'sale', method: 'gift', amount: '20.00' },
        { kind: 'return', method: 'cash', amount: '30.25' },
      ],
      [
        { direction: 'out', amount: '200.00' },
        { direction: 'in', amount: '10.00' },
      ],
      '179.25'
    )
    expect(count).toEqual({ cash: '270.25', card: '80.00', gift: '20.00', expected: '180.25', difference: '-1.00' })
  })

  it('eşiğe eşit fark onay istemez, eksik ve fazla aynı sayılır', () => {
    expect(exceeds('50.00', '50')).toBe(false)
    expect(exceeds('-50.01', '50')).toBe(true)
    expect(exceeds('50.01', '50')).toBe(true)
  })
})
