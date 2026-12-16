import { describe, expect, it } from 'vitest'
import { Money, Quantity, UnitPrice, allocateProportional, computeLine, convertMoney, ratio, sumLines, taxBreakdown } from '../src/index.ts'

const TRY = 'TRY'
const kdv20 = ratio(20, 100)

describe('satır hesapları', () => {
  it('miktar × birim fiyat × (1 − iskonto) kuruşa yarıma yuvarlanır; KDV satırda yuvarlanır', () => {
    const line = computeLine({
      quantity: Quantity.parse('3', 'adet', 0),
      unitPrice: UnitPrice.parse('12.3456', TRY),
      discount: ratio(10, 100),
      taxRate: kdv20,
    })
    // 3 × 12,3456 = 37,0368 → brüt 37,04; net 37,0368 × 0,9 = 33,33312 → 33,33; iskonto 3,71
    expect(line.gross.toDecimalString()).toBe('37.04')
    expect(line.net.toDecimalString()).toBe('33.33')
    expect(line.discount.toDecimalString()).toBe('3.71')
    expect(line.tax.toDecimalString()).toBe('6.67')
    expect(line.payable.toDecimalString()).toBe('40.00')
  })

  it('kesirli miktar ve tevkifat', () => {
    const line = computeLine({
      quantity: Quantity.parse('2.5', 'kg', 3),
      unitPrice: UnitPrice.parse('1000', TRY),
      taxRate: kdv20,
      withholding: ratio(7, 10),
    })
    expect([line.net, line.tax, line.withheld, line.payable].map((m) => m.toDecimalString())).toEqual(['2500.00', '500.00', '350.00', '2650.00'])
  })

  it('belge toplamı satır toplamıdır; vergi dökümü orana göre gruplar', () => {
    const a = computeLine({ quantity: Quantity.of(1, 'adet'), unitPrice: UnitPrice.parse('0.3333', TRY), taxRate: kdv20 })
    const b = computeLine({ quantity: Quantity.of(1, 'adet'), unitPrice: UnitPrice.parse('0.3333', TRY), taxRate: kdv20 })
    const c = computeLine({ quantity: Quantity.of(2, 'adet'), unitPrice: UnitPrice.parse('10', TRY), taxRate: ratio(1, 100) })
    const total = sumLines([a, b, c], TRY)
    expect(total.net.toDecimalString()).toBe('20.66')
    expect(total.tax.toDecimalString()).toBe('0.34') // 0,07 + 0,07 + 0,20
    const groups = taxBreakdown(
      [
        { taxRate: kdv20, amounts: a },
        { taxRate: ratio(2, 10), amounts: b },
        { taxRate: ratio(1, 100), amounts: c },
      ],
      TRY
    )
    expect(groups.map((g) => [g.rate.numerator, g.base.toDecimalString(), g.tax.toDecimalString()])).toEqual([
      [1, '20.00', '0.20'],
      [20, '0.66', '0.14'],
    ])
  })

  it('geçersiz oranlar reddedilir', () => {
    const base = { quantity: Quantity.of(1, 'adet'), unitPrice: UnitPrice.of(10000, TRY), taxRate: kdv20 }
    expect(() => computeLine({ ...base, discount: ratio(11, 10) })).toThrow(/İskonto/)
    expect(() => computeLine({ ...base, withholding: ratio(-1, 10) })).toThrow(/Tevkifat/)
  })
})

describe('kur ve dağıtım', () => {
  it('kur çevrimi hedef küçük birime yuvarlanır', () => {
    expect(convertMoney(Money.parse('100.00', 'USD'), '38.123456', TRY).toDecimalString()).toBe('3812.35')
    expect(convertMoney(Money.parse('1000', 'TRY'), '0.026231', 'USD').toDecimalString()).toBe('26.23')
    expect(convertMoney(Money.parse('10.00', 'EUR'), '163.5', 'JPY').amount).toBe(1635)
  })

  it('orantılı dağıtım toplamı korur, kalanı en büyük kalana verir', () => {
    const parts = allocateProportional(Money.parse('10.00', TRY), ['33.33', '33.33', '33.34'].map((x) => Money.parse(x, TRY)))
    expect(parts.map((p) => p.toDecimalString())).toEqual(['3.33', '3.33', '3.34'])
    const neg = allocateProportional(Money.parse('-0.05', TRY), [Money.parse('1', TRY), Money.parse('2', TRY)])
    expect(neg.map((p) => p.amount)).toEqual([-2, -3])
    expect(neg.reduce((a, b) => a + b.amount, 0)).toBe(-5)
  })
})
