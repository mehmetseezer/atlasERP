import { describe, expect, it } from 'vitest'
import { capability, isqrt } from '../../domain/capability.ts'
import { QTY, parse } from '../../domain/decimal.ts'

const group = (...values: string[]) => values.map((v) => parse(v, QTY))
const limits = (lower: string | null, upper: string | null) => ({ lower: lower === null ? null : parse(lower, QTY), upper: upper === null ? null : parse(upper, QTY) })

describe('süreç yeterliliği', () => {
  it('tam sayı karekök', () => {
    expect([0n, 1n, 15n, 16n, 17n, 10n ** 30n].map(isqrt)).toEqual([0n, 1n, 3n, 4n, 4n, 10n ** 15n])
  })
  it('tek grupta Cpk ile Ppk aynıdır; kayma yakın limitten ölçülür', () => {
    // Ortalama 10, sapma 1: Cp = 12/6 = 2; Cpk = min(4, 8)/3 = 1,33
    const c = capability([group('9', '10', '11')], limits('6', '18'))
    expect(c).toMatchObject({ count: 3, mean: 100_000n, deviation: 100_000_000n, cp: 200n, cpk: 133n, ppk: 133n, outside: 0 })
  })
  it('gruplar arası kayma Cpk yi değil Ppk yi düşürür', () => {
    const c = capability([group('9', '11'), group('12', '14')], limits('0', '23'))
    // Grup içi varyans 2; toplam varyans 13/3
    expect(c.cpk).toBe(271n)
    expect(c.ppk).toBe(184n)
  })
  it('tek ölçümlü muayenelerde hareketli açıklık kullanılır; tek limitte Cp yoktur', () => {
    // Açıklıkların ortalaması 1, sapma 0,8865; (13 − 10,5) / 2,6596
    const c = capability([group('10'), group('11'), group('10'), group('11')], limits(null, '13'))
    expect(c).toMatchObject({ cp: null, cpk: 94n })
  })
  it('ortalama limit dışındaysa Cpk eksidir; sapma sıfırsa hesaplanmaz', () => {
    expect(capability([group('11', '13')], limits('0', '10')).cpk).toBeLessThan(0n)
    expect(capability([group('10', '10')], limits('0', '20'))).toMatchObject({ cpk: null, ppk: null, deviation: 0n })
    expect(capability([group('10')], limits('0', '9'))).toMatchObject({ cpk: null, deviation: null, outside: 1 })
  })
})
