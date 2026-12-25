/** Fiş hesabı: KDV dahil satır, iade payı ve toplu faturanın kuruşu kuruşuna tutması. */
import { describe, expect, it } from 'vitest'
import { Money, ratio } from '@atlas/kernel'
import { invoiceNets, lineTotals, receiptTotals, refundOf, shelfPrice } from '../../domain/pricing.ts'

describe('pos · fiş hesabı', () => {
  it('ödenen tutar etiket fiyatı × miktardır; KDV içinden ayrılır', () => {
    expect(lineTotals({ qty: '3', unitPrice: '9.99', discountRate: '0', taxRate: '1/5' })).toEqual({ gross: '29.97', discount: '0.00', total: '29.97', net: '24.98', tax: '4.99' })
    expect(lineTotals({ qty: '0.350', unitPrice: '189.90', discountRate: '12.5', taxRate: '1/100' })).toMatchObject({ gross: '66.47', total: '58.16', discount: '8.31' })
  })

  it('KDV hariç liste fiyatı raf fiyatına bir kez yuvarlanır', () => {
    expect(shelfPrice('8.3250', false, '1/5')).toBe('9.99')
    expect(shelfPrice('119.9000', true, '1/5')).toBe('119.90')
  })

  it('parça parça iadelerin toplamı satışı tutar', () => {
    const sold = { qty: '3', total: '10.00' }
    const first = refundOf(sold, { qty: '0', total: '0.00' }, '1')
    const second = refundOf(sold, { qty: '1', total: first }, '1')
    const third = refundOf(sold, { qty: '2', total: '6.67' }, '1')
    expect([first, second, third]).toEqual(['3.33', '3.34', '3.33'])
  })

  it('toplu fatura satırları, KDV satır bazında yuvarlansa da kasadan geçen toplamı verir', () => {
    for (const [n, d] of [[1, 5], [1, 10], [1, 100], [0, 1]] as const)
      for (let kurus = 1_000; kurus < 1_400; kurus++) {
        const total = Money.of(kurus, 'TRY')
        const nets = invoiceNets(total.toDecimalString(), `${n}/${d}`).map((v) => Money.parse(v, 'TRY'))
        const sum = nets.reduce((s, net) => s.add(net).add(net.multiply(ratio(n, d))), Money.zero('TRY'))
        expect(sum.toDecimalString(), `%${(n * 100) / d}`).toBe(total.toDecimalString())
      }
  })

  it('fiş toplamı satırların toplamıdır', () => {
    const lines = ['9.99', '0.05'].map((unitPrice) => lineTotals({ qty: '1', unitPrice, discountRate: '0', taxRate: '1/5' }))
    expect(receiptTotals(lines)).toEqual({ subtotal: '8.37', discount: '0.00', tax: '1.67', total: '10.04' })
  })
})
