/** finance alan kuralları (Modül Kitapçığı finance, iş kuralları 2, 3, 6 ve kabul kriterleri 1, 2). */
import { ratio } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import {
  cancelBlocker,
  computeInvoice,
  ledgerAmounts,
  parsePercent,
  paymentState,
  type LineTax,
} from '../../domain/invoice.ts'

const vat = (id: string, n: number, d = 100): LineTax => ({
  taxId: id,
  type: 'vat',
  gibCode: '0015',
  rate: ratio(n, d),
})
const line = (qty: string, unitPrice: string, taxes: LineTax[], extra: Record<string, unknown> = {}) => ({
  qty,
  unitPrice,
  discount: ratio(0),
  taxes,
  ...extra,
})

describe('vergi dökümü (iş kuralı 2)', () => {
  it('3 satırlı, iki farklı KDV oranlı faturada KDV satırda yuvarlanır, döküm satırların toplamıdır', () => {
    // Satırda 0,07 + 0,07 = 0,14; toplam matrah üzerinden yuvarlansaydı 0,13 olurdu.
    const c = computeInvoice(
      [
        line('1', '0.3333', [vat('k20', 20)]),
        line('1', '0.3333', [vat('k20', 20)]),
        line('1', '10.0500', [vat('k10', 10)]),
      ],
      'TRY'
    )
    const k20 = c.taxes.find((t) => t.taxId === 'k20')!
    const k10 = c.taxes.find((t) => t.taxId === 'k10')!
    expect(k20.base.toDecimalString()).toBe('0.66')
    expect(k20.amount.toDecimalString()).toBe('0.14')
    expect(k10.amount.toDecimalString()).toBe('1.01')
    const lineTax = c.lines.reduce((s, l) => s + Math.round(Number(l.tax.toDecimalString()) * 100), 0)
    const breakdown = c.taxes.reduce((s, t) => s + Math.round(Number(t.amount.toDecimalString()) * 100), 0)
    expect(lineTax).toBe(breakdown)
    expect(c.totals.tax.toDecimalString()).toBe('1.15')
    expect(c.totals.total.toDecimalString()).toBe(c.totals.subtotal.add(c.totals.tax).toDecimalString())
  })

  it('iskonto satır matrahından düşülür', () => {
    const c = computeInvoice([line('2', '100', [vat('k20', 20)], { discount: parsePercent('10')! })], 'TRY')
    expect(c.totals.subtotal.toDecimalString()).toBe('180.00')
    expect(c.totals.discount.toDecimalString()).toBe('20.00')
    expect(c.totals.total.toDecimalString()).toBe('216.00')
  })
})

describe('tevkifat, istisna ve stopaj (iş kuralı 3)', () => {
  it('10.000 TL + %20 KDV, 9/10 tevkifat: KDV 2.000, tevkif 1.800, tahsil edilecek 10.200', () => {
    const c = computeInvoice(
      [line('1', '10000', [vat('k20', 20)], { withholding: { code: '601', rate: ratio(9, 10) } })],
      'TRY'
    )
    expect(c.totals.tax.toDecimalString()).toBe('2000.00')
    expect(c.totals.withheld.toDecimalString()).toBe('1800.00')
    expect(c.totals.total.toDecimalString()).toBe('12000.00')
    expect(c.totals.payable.toDecimalString()).toBe('10200.00')
    expect(c.taxes[0]!.withholdingCode).toBe('601')
  })

  it('istisna kodlu satırın KDV’si hesaplanmaz, dökümde kodla görünür', () => {
    const c = computeInvoice([line('1', '500', [vat('k20', 20)], { exemptionCode: '301' })], 'TRY')
    expect(c.totals.tax.toDecimalString()).toBe('0.00')
    expect(c.taxes[0]).toMatchObject({ exemptionCode: '301' })
    expect(c.taxes[0]!.base.toDecimalString()).toBe('500.00')
  })

  it('stopaj ödenecek tutardan düşülür, toplama eklenmez', () => {
    const c = computeInvoice(
      [
        line('1', '1000', [
          vat('k20', 20),
          { taxId: 'st', type: 'income_withholding', gibCode: '0003', rate: ratio(20, 100) },
        ]),
      ],
      'TRY'
    )
    expect(c.totals.total.toDecimalString()).toBe('1200.00')
    expect(c.totals.withheld.toDecimalString()).toBe('200.00')
    expect(c.totals.payable.toDecimalString()).toBe('1000.00')
  })
})

describe('durum ve cari hareket', () => {
  it('ödeme durumu kalan tutardan türetilir', () => {
    expect(paymentState('100.00', '100.00')).toBe('unpaid')
    expect(paymentState('100.00', '40.00')).toBe('partial')
    expect(paymentState('100.00', '0.00')).toBe('paid')
  })

  it('kapatılmış fatura iptal edilemez (iş kuralı 6)', () => {
    expect(cancelBlocker('100.00', '100.00')).toBeUndefined()
    expect(cancelBlocker('100.00', '60.00')).toMatch(/kapatma/)
  })

  it('satış faturası cariyi borçlandırır, alış faturası alacaklandırır; iptal ters kayıttır', () => {
    expect(ledgerAmounts('sale', '120.00')).toEqual({ debit: '120.00', credit: '0.00' })
    expect(ledgerAmounts('purchase', '120.00')).toEqual({ debit: '0.00', credit: '120.00' })
    expect(ledgerAmounts('sale', '120.00', true)).toEqual({ debit: '0.00', credit: '120.00' })
    expect(ledgerAmounts('sale_return', '50.00')).toEqual({ debit: '0.00', credit: '50.00' })
  })
})
