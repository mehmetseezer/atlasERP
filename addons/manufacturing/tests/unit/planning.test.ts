/** Üretim hesapları: malzeme ihtiyacı, otomatik tüketim, süre, maliyet ve reçete döngüsü. */
import { describe, expect, it } from 'vitest'
import { COST, MINUTES, QTY, VALUE, format, parse } from '../../domain/decimal.ts'
import { backflushQty, costParts, findCycle, materialNeed, maxOutput, operationCost, standardMinutes, unitCostOf } from '../../domain/planning.ts'

const q = (v: string) => parse(v, QTY)

describe('manufacturing · malzeme ihtiyacı', () => {
  it('100 mamul, satırda 2 adet ve %5 fire: 210 (kabul 1)', () => {
    expect(format(materialNeed({ qty: '2', scrapPercent: '5' }, q('100'), '1', 0), QTY)).toBe('210.000')
  })
  it('birimin ondalığına yukarı yuvarlar', () => {
    expect(format(materialNeed({ qty: '1', scrapPercent: '5' }, q('10'), '1', 0), QTY)).toBe('11.000')
    expect(format(materialNeed({ qty: '1', scrapPercent: '0' }, q('1'), '3', 3), QTY)).toBe('0.334')
  })
  it('kısmi bildirimlerin tüketimi toplamda ihtiyacı aşmaz', () => {
    const first = backflushQty(q('210'), 0n, q('60'), q('100'), 0)
    const second = backflushQty(q('210'), first, q('100'), q('100'), 0)
    expect([format(first, QTY), format(first + second, QTY)]).toEqual(['126.000', '210.000'])
  })
  it('elle fazla tüketilmişse otomatik tüketim eksiye düşmez', () => {
    expect(backflushQty(q('10'), q('12'), q('1'), q('1'), 0)).toBe(0n)
  })
  it('tolerans planlanan miktarın yüzdesidir', () => {
    expect(format(maxOutput(q('100'), '5'), QTY)).toBe('105.000')
  })
})

describe('manufacturing · süre ve maliyet', () => {
  it('standart süre hazırlık ve birim süreden, verimliliğe bölünerek çıkar', () => {
    expect(format(standardMinutes({ setup: '30', run: '1.5', efficiency: '100' }, q('100')), MINUTES)).toBe('180.00')
    expect(format(standardMinutes({ setup: '30', run: '1.5', efficiency: '50' }, q('100')), MINUTES)).toBe('360.00')
  })
  it('operasyon tutarı, genel gider payı ve birim maliyet', () => {
    const operation = operationCost(parse('90', MINUTES), '200')
    expect(format(operation, VALUE)).toBe('300.00')
    const cost = costParts(parse('1000', VALUE), operation, '10')
    expect(format(cost.total, VALUE)).toBe('1330.00')
    expect(format(unitCostOf(cost.total, q('100')), COST)).toBe('13.3000')
  })
})

describe('manufacturing · reçete döngüsü', () => {
  const tree: Record<string, string[]> = { masa: ['ayak'], ayak: ['vida'], vida: [] }
  it('ürün alt seviyesinde kendisini içeremez (kabul 2)', () => {
    expect(findCycle('vida', ['masa'], (id) => tree[id] ?? [])).toEqual(['masa', 'ayak', 'vida'])
    expect(findCycle('masa', ['masa'], () => [])).toEqual(['masa'])
  })
  it('döngüsüz reçete ve ortak malzeme geçerlidir', () => {
    expect(findCycle('dolap', ['masa', 'vida'], (id) => tree[id] ?? [])).toBeUndefined()
  })
})
