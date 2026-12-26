import { describe, expect, it } from 'vitest'
import { QTY, format, parse } from '../../domain/decimal.ts'
import { gtinForms, parseGs1 } from '../../domain/gs1.ts'
import { suggestQty } from '../../domain/replenishment.ts'

const GS = String.fromCharCode(29)

describe('stock · GS1 etiketi', () => {
  it('parantezli ve ayraçlı biçimde ürün, lot, son kullanma ve adet okunur', () => {
    const want = { gtin: '08690000000012', lot: 'L-7', expiry: '2027-06-30' }
    expect(parseGs1('(01)08690000000012(17)270630(10)L-7')).toMatchObject(want)
    expect(parseGs1(`010869000000001217270630` + `10L-7${GS}3712`)).toMatchObject({ ...want, count: '12' })
    expect(parseGs1(`010869000000001221SN-1`)).toMatchObject({ serial: 'SN-1' })
  })
  it('düz ürün barkodu GS1 etiketi sayılmaz', () => {
    expect(parseGs1('8690000000012')).toBeUndefined()
    expect(gtinForms('08690000000012')).toContain('8690000000012')
  })
})

describe('stock · ikmal miktarı', () => {
  const s = (p: string, min: string, max: string, m = '0') => format(suggestQty(parse(p, QTY), parse(min, QTY), parse(max, QTY), parse(m, QTY)), QTY)
  it('en az miktarın altında en çok miktara tamamlar, katına yuvarlar', () => {
    expect(s('10', '10', '50')).toBe('0.000')
    expect(s('9.999', '10', '50')).toBe('40.001')
    expect(s('7', '10', '50', '6')).toBe('48.000')
    expect(s('-5', '0', '0')).toBe('5.000')
  })
})
