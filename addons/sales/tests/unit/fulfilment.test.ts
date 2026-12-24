import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import {
  belowListLimit,
  creditDecision,
  creditableQty,
  deliveryOverrun,
  deliveryStatusOf,
  exceedsMaxDiscount,
  effectiveInvoicePolicy,
  invoiceLimit,
  invoicePrice,
  invoiceStatusOf,
  invoiceableQty,
  lineDiscount,
  qtyText,
  uninvoicedDeliveries,
  uninvoicedShare,
  waivedQty,
} from '../../domain/fulfilment.ts'
import { convertUnitPrice, parsePercent } from '../../domain/sales.ts'

const TRY = (v: string) => Money.parse(v, 'TRY')
const line = (qty: string, qtyDelivered = '0', qtyInvoiced = '0') => ({ qty, qtyDelivered, qtyInvoiced })

describe('sevk ve fatura durumu', () => {
  it('10 adetten 6 sevk: kısmi; sevk politikasında faturalanabilir 6 (kabul 4, 5)', () => {
    const l = line('10', '6')
    expect(deliveryStatusOf([l])).toBe('partial')
    expect(qtyText(invoiceableQty(l, 'delivered'))).toBe('6')
    expect(qtyText(invoiceableQty(l, 'ordered'))).toBe('10')
    expect(invoiceStatusOf([l], 'delivered')).toBe('to_invoice')
    expect(invoiceStatusOf([line('10', '6', '6')], 'delivered')).toBe('partial')
    expect(qtyText(invoiceableQty(line('10', '6', '6'), 'delivered'))).toBe('0')
  })

  it('tüm satırlar tamamlanınca full; hiç hareket yoksa none', () => {
    expect(deliveryStatusOf([line('10', '10'), line('2.5', '2.5')])).toBe('full')
    expect(deliveryStatusOf([line('10'), line('2')])).toBe('none')
    expect(invoiceStatusOf([line('10', '10', '10')], 'ordered')).toBe('full')
    expect(invoiceStatusOf([line('10')], 'delivered')).toBe('none')
    expect(invoiceStatusOf([line('10')], 'ordered')).toBe('to_invoice')
  })

  it('teslim toleransı: %10 ile 11 adet geçer, 12 adet geçmez (iş kuralı 7)', () => {
    const ten = parsePercent('10')!
    expect(deliveryOverrun('10', '11', ten)).toEqual({ allowed: true, over: '1' })
    expect(deliveryOverrun('10', '12', ten)).toEqual({ allowed: false, over: '2' })
    expect(deliveryOverrun('10', '11', parsePercent('0')!).allowed).toBe(false)
    expect(deliveryOverrun('10', '9', ten)).toEqual({ allowed: true, over: '0' })
  })
})

describe('iskonto üst sınırı ve kredi', () => {
  it('zincir iskonto %10 + %5 = %14,5, sınır %12 ise aşılır (iş kuralı 3)', () => {
    const d = lineDiscount(['10', '5', '0'])
    expect(exceedsMaxDiscount([d], parsePercent('12'))).toBe(true)
    expect(exceedsMaxDiscount([d], parsePercent('14.5'))).toBe(false)
    expect(exceedsMaxDiscount([d], undefined)).toBe(false)
  })

  it('limit 400.000, açık 287.400 iken 120.000 sipariş blokeye düşer (kabul 3)', () => {
    const input = { limit: TRY('400000'), exposure: TRY('287400'), order: TRY('120000') }
    const hold = creditDecision({ ...input, mode: 'block' })
    expect(hold.result).toBe('hold')
    expect(hold.total.toDecimalString()).toBe('407400.00')
    expect(hold.over!.toDecimalString()).toBe('7400.00')
    expect(creditDecision({ ...input, mode: 'warn' }).result).toBe('warn')
    expect(creditDecision({ ...input, mode: 'off' }).result).toBe('ok')
    expect(creditDecision({ ...input, limit: null, mode: 'block' }).result).toBe('ok')
    expect(creditDecision({ ...input, order: TRY('112600'), mode: 'block' }).result).toBe('ok')
  })
})

describe('siparişten faturaya aktarım', () => {
  const price = (over: object) =>
    invoicePrice({
      qty: '3',
      unitPrice: '100.0000',
      discounts: ['0', '0', '0'],
      includesTax: false,
      subtotal: '300.00',
      ...over,
    })

  it('tam çevrilen zincir iskonto tek yüzde olur: %10 + %5 = %14,5', () => {
    expect(price({ discounts: ['10', '5', '0'], subtotal: '256.50' })).toEqual({
      unitPrice: '100.0000',
      discount: '14.5',
    })
  })

  it('iki ondalığa sığmayan zincir iskonto ve KDV dahil fiyat net birim fiyatla aktarılır', () => {
    // %7,5 + %3,3 = %10,5525
    expect(price({ discounts: ['7.5', '3.3', '0'], subtotal: '268.34' })).toEqual({
      unitPrice: '89.4467',
      discount: '0',
    })
    expect(price({ includesTax: true, subtotal: '250.00' })).toEqual({ unitPrice: '83.3333', discount: '0' })
  })

  it('kapatılan siparişte yalnızca sevk edilen faturalanır', () => {
    expect(effectiveInvoicePolicy('done', 'ordered')).toBe('delivered')
    expect(effectiveInvoicePolicy('confirmed', 'ordered')).toBe('ordered')
  })

  it('faturalanan miktar en eski sevkten düşülür; kalan sevkler irsaliye bilgisi olur', () => {
    const d = (documentId: string, lineId: string, qty: string) => ({ documentId, lineId, qty })
    const all = [d('S1', 'a', '6'), d('S2', 'a', '4'), d('S2', 'b', '1')]
    const ids = (m: Array<[string, string]>) => uninvoicedDeliveries(all, new Map(m)).map((x) => x.documentId)
    expect(ids([])).toEqual(['S1', 'S2'])
    expect(ids([['a', '6']])).toEqual(['S2'])
    expect(ids([['a', '2']])).toEqual(['S1', 'S2'])
    expect(
      ids([
        ['a', '10'],
        ['b', '1'],
      ])
    ).toEqual([])
  })
})

describe('liste fiyatı, kalan risk ve fatura sınırı', () => {
  it('liste fiyatının altına inmek iskonto sayılır; satır iskontosuyla birlikte ölçülür', () => {
    const below = (unitPrice: string, discount: string, listPrice: string | null = '100') =>
      belowListLimit({ listPrice, unitPrice, discount: parsePercent(discount)! }, parsePercent('10'))
    expect(below('90', '0')).toBe(false)
    expect(below('89.99', '0')).toBe(true)
    expect(below('95', '5')).toBe(false)
    expect(below('95', '6')).toBe(true)
    expect(below('1', '0', null)).toBe(false)
    expect(belowListLimit({ listPrice: '100', unitPrice: '1', discount: parsePercent('0')! }, undefined)).toBe(false)
  })

  it('liste fiyatı belge para birimine 4 ondalıkla çevrilir', () => {
    expect(convertUnitPrice('4000', '1', '40')).toBe('100.0000')
    expect(convertUnitPrice('10', '45', '40')).toBe('11.2500')
    expect(convertUnitPrice('100', '1', '34.5')).toBe('2.8986')
  })

  it('kısmen faturalanan satırın yalnızca kalan payı risktir', () => {
    expect(uninvoicedShare({ ...line('10', '6', '6'), total: TRY('1200') }).toDecimalString()).toBe('480.00')
    expect(uninvoicedShare({ ...line('10', '10', '12'), total: TRY('1200') }).toDecimalString()).toBe('0.00')
  })

  it('fatura sınırı politikaya göre; fazla sevk edilen de faturalanabilir', () => {
    expect(qtyText(invoiceLimit(line('10', '6'), 'delivered'))).toBe('6')
    expect(qtyText(invoiceLimit(line('10', '6'), 'ordered'))).toBe('10')
    expect(qtyText(invoiceLimit(line('10', '10.5'), 'ordered'))).toBe('10.5')
  })

  it('faturalanmadan dönen mal faturalanmaz; faturalanan fazlası için iade faturası gerekir', () => {
    // 10 sevk, 6 fatura, 3 iade: net 7 faturalanmalı, 1 kaldı; iade faturası gerekmez.
    expect(creditableQty(line('10', '10', '6'), '3', 'delivered')).toBe('0')
    expect(qtyText(invoiceableQty({ ...line('10', '10', '6'), qtyWaived: waivedQty('3', '0') }, 'delivered'))).toBe('1')
    // Tamamı faturalı: 3 iade faturası gerekir; kesilince kalan sevk yine faturalanabilir.
    expect(creditableQty(line('10', '10', '10'), '3', 'delivered')).toBe('3')
    expect(creditableQty(line('10', '6', '6'), '3', 'delivered')).toBe('3')
    expect(waivedQty('3', '3')).toBe('0')
    expect(qtyText(invoiceableQty({ ...line('10', '10', '6'), qtyWaived: '0' }, 'delivered'))).toBe('4')
    expect(invoiceStatusOf([{ ...line('10', '10', '7'), qtyWaived: '3' }], 'delivered')).toBe('full')
  })
})
