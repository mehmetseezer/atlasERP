import { describe, expect, it } from 'vitest'
import {
  barcodeError,
  cartesian,
  combinationKey,
  formatRatio,
  gs1CheckDigit,
  normalizeDecimal,
  parseDecimal,
  ratio,
  suggestValueCode,
  unitRatios,
  variantCode,
  type UnitInfo,
} from '../../domain/product.ts'

const unit = (code: string, categoryCode: string, n: bigint, d = 1n, convertible = true): UnitInfo => ({
  code,
  categoryCode,
  convertible,
  factor: ratio(n, d),
  rounding: 3,
})

describe('ürün kuralları', () => {
  it('GS1 kontrol hanesi ve barkod doğrulaması (kural 1, kabul 2)', () => {
    expect(gs1CheckDigit('590123412345')).toBe(7)
    expect(barcodeError('ean13', '5901234123457')).toBeUndefined()
    expect(barcodeError('ean13', '5901234123458')).toMatch(/kontrol hanesi hatalı \(olması gereken 7\)/)
    expect(barcodeError('ean13', '86900000')).toMatch(/13 haneli/)
    expect(barcodeError('ean8', '96385074')).toBeUndefined()
    expect(barcodeError('upc', '036000291452')).toBeUndefined()
    expect(barcodeError('internal', 'abc')).toMatch(/büyük harf/)
    expect(barcodeError('code128', 'Abc-123/x')).toBeUndefined()
  })

  it('kartezyen çarpım: 3 renk × 4 beden = 12 kombinasyon (kabul 1)', () => {
    const combos = cartesian([
      ['k', 'm', 's'],
      ['S', 'M', 'L', 'XL'],
    ])
    expect(combos).toHaveLength(12)
    expect(combos[0]).toEqual(['k', 'S'])
    expect(combinationKey(['b', 'a'])).toBe('a,b')
    const values = [
      { attribute: 'Renk', code: 'KRM' },
      { attribute: 'Beden', code: 'M' },
    ]
    expect(variantCode('TSHIRT', values)).toBe('TSHIRT-KRM-M')
    expect(variantCode('TSHIRT', values, '{kod}-{beden}-{renk}')).toBe('TSHIRT-M-KRM')
    expect(variantCode('TSHIRT', values, '{kod}.{beden}')).toBe('TSHIRT.M-KRM')
    expect(suggestValueCode('Koyu Lacivert')).toBe('KOYU-LACIVERT')
  })

  it('ondalık metin oran olarak işlenir; float yok', () => {
    expect(normalizeDecimal('12,500')).toBe('12.5')
    expect(normalizeDecimal('0')).toBeUndefined()
    expect(parseDecimal('1.1234567')).toBeUndefined()
    expect(formatRatio(ratio(1n, 3n), 3)).toBe('0.333')
    expect(formatRatio(ratio(2n, 3n), 0)).toBe('1')
  })

  it('birim oranları: aynı kategori base oranıyla, koli ürün çevrimiyle (kural 3)', () => {
    const units = new Map(
      [
        unit('C62', 'unit', 1n),
        unit('KGM', 'weight', 1n),
        unit('GRM', 'weight', 1n, 1000n),
        unit('CT', 'packaging', 1n, 1n, false),
        unit('PA', 'packaging', 1n, 1n, false),
      ].map((u) => [u.code, u])
    )
    const stock = units.get('KGM')!
    const plain = unitRatios(stock, units, [])
    expect(plain.get('GRM')).toEqual(ratio(1n, 1000n))
    expect(plain.has('CT')).toBe(false)
    // 1 koli = 12 kg, 1 koli = 4 paket → 1 paket = 3 kg
    const chained = unitRatios(stock, units, [
      { from: 'CT', to: 'KGM', factor: ratio(12n, 1n) },
      { from: 'CT', to: 'PA', factor: ratio(4n, 1n) },
    ])
    expect(chained.get('CT')).toEqual(ratio(12n, 1n))
    expect(chained.get('PA')).toEqual(ratio(3n, 1n))
  })
})
