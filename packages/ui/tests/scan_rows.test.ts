import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { addLot, addQty, pickRow } from '../js/lib/scan_rows.js'

describe('barkod okutmanın satırlara işlenmesi', () => {
  it('miktarlar ondalık hatası olmadan toplanır', () => {
    expect(addQty('0.1', '0.2')).toBe('0.3')
    expect(addQty('1,5', '1.000')).toBe('2.5')
  })

  it('aynı üründen birden çok satırda önce dolmamış satır seçilir; hepsi doluysa okutma reddedilir', () => {
    const rows = [
      { id: 'a', qty: '2', remaining: '2.000' },
      { id: 'b', qty: '1', remaining: '3.000' },
    ]
    const lines = [{ lineId: 'a', qty: '1.000' }, { lineId: 'b', qty: '1.000' }]
    expect(pickRow(rows, lines).row.id).toBe('b')
    expect(pickRow(rows, [{ lineId: 'b', qty: '12.000' }])).toBeNull()
  })

  it('lot miktarı birikir, son kullanma tarihi korunur; aynı seri iki kez girmez', () => {
    const first = addLot('', { code: 'L1', qty: '2.000', expiry: '2027-06-30', serial: false })
    expect(first).toBe('L1: 2: 2027-06-30')
    expect(addLot(first, { code: 'L1', qty: '1', expiry: null, serial: false })).toBe('L1: 3: 2027-06-30')
    expect(addLot('SN1', { code: 'SN2', serial: true })).toBe('SN1, SN2')
    expect(addLot('SN1, SN2', { code: 'SN2', serial: true })).toBeNull()
  })
})
