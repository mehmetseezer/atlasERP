import { describe, expect, it } from 'vitest'
import { ratio } from '@atlas/kernel'
import {
  chainDiscount,
  computeSalesLine,
  parsePercent,
  percentText,
  quotationState,
  sumSalesLines,
} from '../../domain/sales.ts'

const p = (t: string) => parsePercent(t)!

describe('zincir iskonto (iş kuralı 2)', () => {
  it('%10 + %5 = %14,5', () => {
    expect(percentText(chainDiscount([p('10'), p('5')]))).toBe('14.5')
    expect(percentText(chainDiscount([p('10'), p('5'), p('2,5')]))).toBe('16.64')
    expect(percentText(chainDiscount([]))).toBe('0')
  })
  it('yüzde girdisi doğrulanır', () => {
    expect(parsePercent('101')).toBeUndefined()
    expect(parsePercent('1,234')).toBeUndefined()
    expect(parsePercent('abc')).toBeUndefined()
    expect(parsePercent('')).toEqual(ratio(0))
  })
})

describe('satır tutarı (kabul 2)', () => {
  const vat20 = ratio(1, 5)
  it('zincir iskontolu satır kuruşa doğru yuvarlanır', () => {
    const a = computeSalesLine({
      qty: '3',
      unitPrice: '33.3333',
      currency: 'TRY',
      discounts: [p('10'), p('5')],
      taxRate: vat20,
      withholding: ratio(0),
      includesTax: false,
    })
    // 3 × 33,3333 = 99,9999 → 100,00; %14,5 iskonto sonrası 85,4999 → 85,50; KDV 17,10
    expect(a.gross.toDecimalString()).toBe('100.00')
    expect(a.net.toDecimalString()).toBe('85.50')
    expect(a.discount.toDecimalString()).toBe('14.50')
    expect(a.tax.toDecimalString()).toBe('17.10')
    expect(a.total.toDecimalString()).toBe('102.60')
  })
  it('KDV dahil fiyat satır bazında geri ayrıştırılır', () => {
    const a = computeSalesLine({
      qty: '1',
      unitPrice: '120',
      currency: 'TRY',
      discounts: [],
      taxRate: vat20,
      withholding: ratio(0),
      includesTax: true,
    })
    expect([a.net.toDecimalString(), a.tax.toDecimalString(), a.total.toDecimalString()]).toEqual([
      '100.00',
      '20.00',
      '120.00',
    ])
  })
  it('tevkifat KDV üzerinden hesaplanır; ödenecekten düşülür', () => {
    const a = computeSalesLine({
      qty: '1',
      unitPrice: '1000',
      currency: 'TRY',
      discounts: [],
      taxRate: vat20,
      withholding: ratio(4, 10),
      includesTax: false,
    })
    expect(a.withheld.toDecimalString()).toBe('80.00')
    expect(a.total.toDecimalString()).toBe('1120.00')
    const t = sumSalesLines([a, a], 'TRY')
    expect(t.total.toDecimalString()).toBe('2240.00')
  })
})

describe('teklif süresi', () => {
  it('geçerlilik tarihi geçen açık teklif süresi dolmuş sayılır', () => {
    expect(quotationState('sent', '2026-01-01', '2026-02-01')).toBe('expired')
    expect(quotationState('won', '2026-01-01', '2026-02-01')).toBe('won')
    expect(quotationState('draft', '2026-03-01', '2026-02-01')).toBe('draft')
  })
})
