import { describe, expect, it } from 'vitest'
import { normalizePlate } from '../../domain/plate.ts'
import { exceedsLimit, tripResult } from '../../domain/profit.ts'
import { documentCheck, latest } from '../../domain/readiness.ts'
import { mapEmbed, mapLinks, tripRoute, type RouteOrder } from '../../domain/route.ts'

describe('sefer kârı', () => {
  it('maliyet satış tutarı oranında bölünür ve kuruşu kuruşuna tutar', () => {
    const r = tripResult(['10000', '5000', '5000'], '14000', '0.01')
    expect(r).toMatchObject({ revenue: '20000.00', cost: '14000.01', profit: '5999.99' })
    expect(r.shares.reduce((sum, s) => sum + Math.round(Number(s.cost) * 100), 0)).toBe(1400001)
    expect(r.shares[1]).toEqual({ cost: '3500.00', profit: '1500.00' })
  })
  it('hiçbir işin fiyatı yoksa eşit bölünür; iş yoksa pay yoktur', () => {
    expect(tripResult([null, null], '1000', null)).toMatchObject({ profit: '-1000.00', shares: [{ cost: '500.00' }, { cost: '500.00' }] })
    expect(tripResult([], '1000', null).shares).toEqual([])
  })
  it('tevkifat sınırı KDV dahil tutara bakar', () => {
    expect(exceedsLimit('12500', 20, '15000')).toBe(false)
    expect(exceedsLimit('12500.01', 20, '15000')).toBe(true)
    expect(exceedsLimit('1', 20, null)).toBe(true)
  })
})

describe('belge denetimi', () => {
  const on = (validTo: string | null) => documentCheck('Muayene', { validTo }, '2026-12-01').state
  it('bitiş günü hâlâ geçerlidir; 30 gün kala uyarır', () => {
    expect([on('2026-11-30'), on('2026-12-01'), on('2026-12-31'), on('2027-01-01'), on(null)]).toEqual(['expired', 'soon', 'soon', 'ok', 'ok'])
    expect(documentCheck('Muayene', undefined, '2026-12-01').state).toBe('missing')
  })
  it('en geç biten belge geçerlidir; süresiz belge hepsinden sonradır', () => {
    expect(latest([{ validTo: '2026-01-01' }, { validTo: '2027-01-01' }])?.validTo).toBe('2027-01-01')
    expect(latest([{ validTo: null }, { validTo: '2027-01-01' }])?.validTo).toBeNull()
    expect(latest([])).toBeUndefined()
  })
})

it('plaka boşluksuz ve büyük harfle saklanır', () => {
  expect(normalizePlate(' 34 abc 123 ')).toBe('34ABC123')
  expect(normalizePlate(' - ')).toBe('')
})

describe('rota', () => {
  const order = (number: string, from: string, to: string, loadOn: string, unloadOn: string | null, stops: RouteOrder['stops'] = []): RouteOrder => ({
    number,
    load: { place: from, address: '', contact: '', on: loadOn, time: '' },
    stops,
    unload: { place: to, address: '', contact: '', on: unloadOn, time: '' },
  })
  const stop = (kind: 'load' | 'unload', place: string) => ({ kind, place, address: '', contact: '' })
  const places = (orders: RouteOrder[]) => tripRoute(orders).map((p) => p.place)
  it('işin durakları yazıldığı sırada kalır', () => {
    expect(places([order('1', 'A', 'D', '2027-01-01', null, [stop('unload', 'B'), stop('load', 'C')])])).toEqual(['A', 'B', 'C', 'D'])
  })
  it('birden çok işte önce yüklenir, sonra gününe göre indirilir', () => {
    expect(places([order('1', 'A', 'Z', '2027-01-01', '2027-01-03', [stop('unload', 'Y')]), order('2', 'B', 'X', '2027-01-01', '2027-01-02')])).toEqual(['A', 'B', 'X', 'Y', 'Z'])
  })
  it('gömülü harita anahtar ister ve 20 ara noktayı aşmaz', () => {
    const at = (n: number) => Array.from({ length: n }, (_v, i) => ({ place: `Yer ${i}`, address: '' }))
    expect(mapEmbed(at(3), '')).toBe('')
    expect(mapEmbed(at(1), 'k')).toBe('')
    expect(new URL(mapEmbed(at(22), 'k')).searchParams.get('waypoints')!.split('|')).toHaveLength(20)
    expect(mapEmbed(at(23), 'k')).toBe('')
  })
  it('harita adresi uzun rotayı böler, aynı yeri art arda yazmaz', () => {
    const at = (...names: string[]) => names.map((place) => ({ place, address: '' }))
    expect(mapLinks(at('A'))).toEqual([])
    const query = (url: string) => Object.fromEntries(new URL(url).searchParams)
    expect(mapLinks(at('A', 'A', 'B & C', 'D')).map(query)).toMatchObject([{ origin: 'A', waypoints: 'B & C', destination: 'D' }])
    expect(mapLinks(at('1', '2', '3', '4', '5', '6')).map(query)).toMatchObject([{ origin: '1', waypoints: '2|3|4', destination: '5' }, { origin: '5', destination: '6' }])
  })
})
