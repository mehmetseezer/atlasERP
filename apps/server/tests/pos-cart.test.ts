/** Kasa ekranının sepet hesabı sunucunun fiş hesabıyla aynı olmalı: çevrim dışı tahsil edilen tutar sonradan değişemez. */
import { describe, expect, it } from 'vitest'
import { lineTotals } from '../../../addons/pos/domain/pricing.ts'
// @ts-expect-error tarayıcı modülü tip bildirimi taşımaz
import { addQty, buildIndex, cartTotal, findCode, lineAmounts, lira, multiplyQty, parseDecimal, readScan, searchItems } from '../../../packages/ui/js/lib/pos_cart.js'

describe('kasa sepeti', () => {
  it('satır tutarı sunucuyla kuruşu kuruşuna aynıdır', () => {
    let seed = 7
    const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max
    for (let i = 0; i < 2_000; i++) {
      const line = { qty: (random(20_000) / 1000 + 0.001).toFixed(3), unitPrice: (random(100_000) / 100).toFixed(2), discountRate: (random(10_001) / 100).toFixed(2) }
      const mine = lineAmounts(line)
      const theirs = lineTotals({ ...line, taxRate: '1/5' })
      expect([lira(mine.gross), lira(mine.discount), lira(mine.total)], JSON.stringify(line)).toEqual([theirs.gross, theirs.discount, theirs.total])
    }
    expect(lira(cartTotal([{ qty: '2', unitPrice: '0.05', discountRate: '' }, { qty: '1', unitPrice: '9.99', discountRate: '' }]))).toBe('10.09')
  })

  it('tutar ve miktar yazımı', () => {
    expect(parseDecimal('1.250,5', 2)).toBe('1250.50')
    expect(parseDecimal('12.5', 2)).toBe('12.50')
    expect(parseDecimal('12,555', 2)).toBeNull()
    expect(parseDecimal('-1', 2)).toBeNull()
    expect(readScan('3*8690001')).toEqual({ qty: '3.000', code: '8690001' })
    expect(readScan('0,5x ELMA')).toEqual({ qty: '0.500', code: 'ELMA' })
    expect(addQty('0.500', '1')).toBe('1.500')
    expect(multiplyQty('3', '6')).toBe('18.000')
  })

  it('barkod ve ad araması', () => {
    const item = (code: string, name: string, category: string) => ({ code, name, category, saleUomCode: 'C62', barcodes: [{ barcode: `869${code}`, uomCode: 'BX', qty: '6' }] })
    const items = [item('SU', 'Doğal Su 0,5 L', 'İçecek'), item('IRMIK', 'İrmik 500 g', 'Gıda')]
    const codes = buildIndex(items)
    expect(findCode(codes, '869su')).toMatchObject({ uomCode: 'BX', qty: '6' })
    expect(findCode(codes, 'yok')).toBeUndefined()
    expect(searchItems(items, { text: 'irmik 500', category: '' }, 10)).toHaveLength(1)
    expect(searchItems(items, { text: '', category: 'İçecek' }, 10)).toHaveLength(1)
  })
})
