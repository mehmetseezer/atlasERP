/** Satın alma alan kuralları (Modül Kitapçığı 15.5, 15.6). */
import { describe, expect, it } from 'vitest'
import { ratio } from '@atlas/kernel'
import { statusOf, usage } from '../../application/agreements.ts'
import { rate } from '../../application/scores.ts'
import {
  billStatusOf,
  cancelBlocker,
  choosePrice,
  computePurchaseLine,
  netUnitPrice,
  parsePercent,
  pickSupplierPrice,
  receiptLimit,
  priceWithinTolerance,
  receiptStatusOf,
  unitPriceToLocal,
  billableQty,
} from '../../domain/purchase.ts'

const price = (over: Partial<Parameters<typeof pickSupplierPrice>[0][number]> = {}) => ({
  id: 'p',
  minQty: '0',
  unitPrice: '10.0000',
  currencyCode: 'TRY',
  validFrom: '',
  validTo: '',
  isPreferred: false,
  leadDays: null,
  supplierProductCode: '',
  ...over,
})

describe('purchase · varsayılan fiyat (iş kuralı 1)', () => {
  it('sözleşme → tedarikçi fiyatı → son alış fiyatı', () => {
    expect(choosePrice({ agreement: '8', supplier: '9', last: '10' })).toEqual({ price: '8', source: 'agreement' })
    expect(choosePrice({ supplier: '9', last: '10' })).toEqual({ price: '9', source: 'supplier_price' })
    expect(choosePrice({ last: '10' })).toEqual({ price: '10', source: 'last_purchase' })
    expect(choosePrice({})).toBeUndefined()
  })

  it('tedarikçi fiyatı: para birimi, tarih ve kademe; tercihli önce', () => {
    const prices = [
      price({ id: 'base' }),
      price({ id: 'tier', minQty: '100', unitPrice: '9.0000' }),
      price({ id: 'old', unitPrice: '8.0000', validTo: '2025-12-31' }),
      price({ id: 'usd', unitPrice: '1.0000', currencyCode: 'USD' }),
    ]
    const at = { date: '2026-06-01', currency: 'TRY' }
    expect(pickSupplierPrice(prices, { ...at, qty: '10' })?.id).toBe('base')
    expect(pickSupplierPrice(prices, { ...at, qty: '150' })?.id).toBe('tier')
    expect(pickSupplierPrice(prices, { ...at, qty: '10', currency: 'USD' })?.id).toBe('usd')
    expect(pickSupplierPrice([...prices, price({ id: 'pref', isPreferred: true })], { ...at, qty: '150' })?.id).toBe(
      'pref'
    )
    expect(pickSupplierPrice(prices, { ...at, qty: '10', currency: 'EUR' })).toBeUndefined()
  })
})

describe('purchase · satır tutarı', () => {
  it('iskonto, KDV ve alıcı tevkifatı', () => {
    const a = computePurchaseLine({
      qty: '10',
      unitPrice: '100',
      currency: 'TRY',
      discount: parsePercent('10')!,
      taxRate: ratio(1, 5),
      withholding: ratio(2, 10),
    })
    expect(a.gross.toDecimalString()).toBe('1000.00')
    expect(a.net.toDecimalString()).toBe('900.00')
    expect(a.tax.toDecimalString()).toBe('180.00')
    expect(a.withheld.toDecimalString()).toBe('36.00')
    expect(a.total.toDecimalString()).toBe('1044.00')
  })
})

describe('purchase · kabul ve fatura durumu', () => {
  const line = (qtyOrdered: string, qtyReceived: string, qtyBilled = '0') => ({ qtyOrdered, qtyReceived, qtyBilled })

  it('100 sipariş, 60 kabul, 60 fatura: kabul kısmi, fatura kısmi (kabul 3)', () => {
    const lines = [line('100', '60', '60')]
    expect(receiptStatusOf(lines)).toBe('partial')
    expect(billStatusOf(lines, 'received')).toBe('partial')
    expect(receiptStatusOf([line('100', '100', '100')])).toBe('full')
    expect(billStatusOf([line('100', '100', '100')], 'received')).toBe('full')
    expect(receiptStatusOf([line('100', '0')])).toBe('none')
  })

  it('kabul veya fatura varsa iptal engellenir', () => {
    expect(cancelBlocker([line('10', '0')])).toBeUndefined()
    expect(cancelBlocker([line('10', '1')])).toMatch(/Mal kabulü/)
    expect(cancelBlocker([line('10', '0', '1')])).toMatch(/Faturalanmış/)
  })

  it('kabul toleransı (iş kuralı 5)', () => {
    expect(receiptLimit('100', parsePercent('5')!)).toBe('105')
    expect(receiptLimit('10', parsePercent('0')!)).toBe('10')
  })
})

describe('üçlü eşleştirme yardımcıları (iş kuralı 6, kabul 4)', () => {
  it('fiyat toleransı yüzde veya tutar içindeyse kabul eder', () => {
    expect(priceWithinTolerance('10.0000', '10.4000', parsePercent('2')!, '0')).toBe(false)
    expect(priceWithinTolerance('10.0000', '10.1500', parsePercent('2')!, '0')).toBe(true)
    expect(priceWithinTolerance('10.0000', '10.4000', parsePercent('2')!, '0,50')).toBe(true)
    expect(priceWithinTolerance('10.0000', '9.9000', parsePercent('0')!, '0')).toBe(false)
    expect(priceWithinTolerance('10.0000', '10.0000', parsePercent('0')!, '0')).toBe(true)
  })
  it('iskonto sonrası birim fiyat ve yerel paraya çeviri', () => {
    expect(netUnitPrice('900.00', '100')).toBe('9.0000')
    expect(netUnitPrice('100.00', '3')).toBe('33.3333')
    expect(unitPriceToLocal('10.4000', '34.250000')).toBe('356.2000')
  })
})

describe('çerçeve sözleşme durumu ve kullanımı (iş kuralı 7)', () => {
  it('etkin sözleşme bitiş tarihi geçince süresi dolmuş sayılır', () => {
    expect(statusOf({ status: 'active', valid_to: '2026-12-31' }, '2026-12-31')).toBe('active')
    expect(statusOf({ status: 'active', valid_to: '2026-12-31' }, '2027-01-01')).toBe('expired')
    expect(statusOf({ status: 'draft', valid_to: '2026-01-01' }, '2027-01-01')).toBe('draft')
  })
  it('kullanım oranı bir ondalıkla; taahhüt yoksa boş', () => {
    expect(usage({ qty_committed: '50', qty_ordered: '40' })).toBe('80.0')
    expect(usage({ qty_committed: '3', qty_ordered: '1' })).toBe('33.3')
    expect(usage({ qty_committed: '0', qty_ordered: '10' })).toBe('')
  })
})

describe('tedarikçi değerlendirme oranı', () => {
  it('yüzde, bir ondalık, yarım yukarı; payda sıfırsa boş', () => {
    expect(rate(1n, 2n)).toBe('50.0')
    expect(rate(1n, 3n)).toBe('33.3')
    expect(rate(2n, 3n)).toBe('66.7')
    expect(rate(0n, 5n)).toBe('0.0')
    expect(rate(1n, 0n)).toBe('')
  })
})

describe('siparişten alış faturasına aktarılacak miktar', () => {
  const line = { qtyOrdered: '10', qtyReceived: '6', qtyBilled: '2' }
  it('politikaya göre kalan; kapatılan siparişte yalnızca kabul edilen; eksi çıkmaz', () => {
    expect(billableQty('confirmed', 'received', line)).toBe('4')
    expect(billableQty('confirmed', 'ordered', line)).toBe('8')
    expect(billableQty('done', 'ordered', line)).toBe('4')
    expect(billableQty('confirmed', 'received', { ...line, qtyBilled: '7' })).toBe('0')
  })
})
