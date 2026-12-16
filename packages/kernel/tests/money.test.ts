import { describe, expect, it } from 'vitest'
import { Money, Quantity, ValidationError, divideRounded, ratio } from '../src/index.ts'

describe('Money (PDF 7.3: küçük birim tam sayı, float yasak)', () => {
  it('float ve geçersiz para birimini reddeder', () => {
    expect(() => Money.of(12.5, 'TRY')).toThrow(ValidationError)
    expect(() => Money.of(Number.MAX_SAFE_INTEGER + 1, 'TRY')).toThrow(ValidationError)
    expect(() => Money.of(100, 'try')).toThrow(ValidationError)
  })

  it('ondalık metni float kullanmadan ayrıştırır ve biçimler', () => {
    expect(Money.parse('12.5', 'TRY').amount).toBe(1250)
    expect(Money.parse('0.1', 'TRY').add(Money.parse('0.2', 'TRY')).toDecimalString()).toBe('0.30')
    expect(Money.parse('-0.005', 'TRY').amount).toBe(-1) // half-up, sıfırdan uzağa
    expect(Money.parse('1.005', 'TRY', 'half-even').amount).toBe(100)
    expect(Money.parse('15', 'JPY').toDecimalString()).toBe('15')
    expect(Money.parse('1.2345', 'KWD').toString()).toBe('1.235 KWD')
    expect(Money.of(-5, 'TRY').toDecimalString()).toBe('-0.05')
    expect(() => Money.parse('1,5', 'TRY')).toThrow(ValidationError)
  })

  it('farklı para birimleri karıştırılamaz', () => {
    expect(() => Money.of(1, 'TRY').add(Money.of(1, 'USD'))).toThrow(/Farklı para birimleri/)
    expect(Money.of(1, 'TRY').equals(Money.of(1, 'USD'))).toBe(false)
  })

  it('oranla çarpar ve yuvarlar (KDV %18)', () => {
    expect(Money.parse('10.05', 'TRY').multiply(ratio(18, 100)).amount).toBe(181) // 180.9 → 181
    expect(Money.of(25, 'TRY').multiply(ratio(1, 10), 'half-even').amount).toBe(2) // 2.5 → 2
    expect(Money.of(35, 'TRY').multiply(ratio(1, 10), 'half-even').amount).toBe(4) // 3.5 → 4
    expect(Money.of(19, 'TRY').multiply(ratio(1, 10), 'down').amount).toBe(1)
    expect(Money.of(11, 'TRY').multiply(ratio(1, 10), 'up').amount).toBe(2)
    expect(() => Money.of(1, 'TRY').multiply(1.18)).toThrow(ValidationError)
  })

  it('birim fiyat × ölçekli miktar', () => {
    const price = Money.parse('12.99', 'TRY')
    expect(price.times(Quantity.parse('2.5', 'kg', 3)).toDecimalString()).toBe('32.48') // 32.475 → 32.48
  })

  it('allocate kuruş kaybetmez', () => {
    const parts = Money.parse('100', 'TRY').allocate([1, 1, 1])
    expect(parts.map((p) => p.amount)).toEqual([3334, 3333, 3333])
    expect(parts.reduce((a, b) => a.add(b)).amount).toBe(10000)
    expect(Money.of(-10, 'TRY').allocate([1, 2]).map((p) => p.amount)).toEqual([-4, -6])
    expect(Money.of(5, 'TRY').allocate([0, 1, 1]).map((p) => p.amount)).toEqual([0, 3, 2])
    expect(() => Money.of(5, 'TRY').allocate([0, 0])).toThrow(ValidationError)
  })

  it('karşılaştırma ve JSON', () => {
    expect(Money.of(5, 'TRY').compare(Money.of(7, 'TRY'))).toBe(-1)
    expect(Money.of(-1, 'TRY').negate().isNegative()).toBe(false)
    expect(JSON.stringify(Money.of(150, 'EUR'))).toBe('{"amount":150,"currency":"EUR"}')
    expect(Object.isFrozen(Money.zero('TRY'))).toBe(true)
  })

  it('güvenli aralık taşmasını yakalar', () => {
    const big = Money.of(Number.MAX_SAFE_INTEGER, 'TRY')
    expect(() => big.add(Money.of(1, 'TRY'))).toThrow(/güvenli/)
  })
})

describe('Quantity (ölçekli tam sayı)', () => {
  it('farklı ölçekleri hizalar, farklı birimi reddeder', () => {
    const a = Quantity.parse('1.5', 'kg', 1)
    const b = Quantity.parse('0.255', 'kg', 3)
    expect(a.add(b).toString()).toBe('1.755 kg')
    expect(a.subtract(b).toDecimalString()).toBe('1.245')
    expect(a.compare(b)).toBe(1)
    expect(Quantity.of(1500, 'kg', 3).equals(Quantity.of(15, 'kg', 1))).toBe(true)
    expect(() => a.add(Quantity.of(1, 'adet'))).toThrow(/Farklı birimler/)
  })

  it('rescale yuvarlar, float reddedilir', () => {
    expect(Quantity.parse('2.345', 'kg', 3).rescale(2).toDecimalString()).toBe('2.35')
    expect(Quantity.of(7, 'adet').multiply(ratio(1, 2)).value).toBe(4)
    expect(() => Quantity.of(1.5, 'adet')).toThrow(ValidationError)
    expect(() => Quantity.of(1, 'adet', 12)).toThrow(ValidationError)
  })

  it('divideRounded negatif değerlerde simetriktir', () => {
    expect(divideRounded(-25n, 10n, 'half-up')).toBe(-3n)
    expect(divideRounded(-25n, 10n, 'half-even')).toBe(-2n)
    expect(divideRounded(-21n, 10n, 'up')).toBe(-3n)
  })
})
