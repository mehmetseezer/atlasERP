import { describe, expect, it } from 'vitest'
import { normalizePlate } from '../../domain/plate.ts'
import { pickRate, rateAmount } from '../../domain/rates.ts'
import { dueDays } from '../../domain/schedule.ts'
import { addDays, storageFee } from '../../domain/charges.ts'
import { jobStatus, shareSale } from '../../domain/legs.ts'
import { exceedsLimit, tripResult } from '../../domain/profit.ts'
import { documentCheck, latest } from '../../domain/readiness.ts'
import { mapEmbed, mapLinks, tripRoute, type RouteOrder } from '../../domain/route.ts'

describe('ayaklar', () => {
  it('ana iş en geride kalan ayağa göre ilerler', () => {
    expect(jobStatus(['planned', 'requested'])).toBe('requested')
    expect(jobStatus(['planned', 'planned'])).toBe('planned')
    expect(jobStatus(['delivered', 'requested'])).toBe('in_transit')
    expect(jobStatus(['delivered', 'delivered'])).toBe('delivered')
  })
  it('satış teslimat ayaklarına ağırlık, palet ya da eşit dağılır; toplama ve dönüş pay almaz', () => {
    const leg = (kind: 'collect' | 'main' | 'return', weightKg: string | null = null, pallets: number | null = null) => ({ kind, weightKg, pallets })
    expect(shareSale('100', [leg('collect', '9'), leg('main', '1'), leg('main', '3'), leg('return')])).toEqual([null, '25.00', '75.00', null])
    expect(shareSale('100', [leg('main', '1', 1), leg('main', null, 4)])).toEqual(['20.00', '80.00'])
    expect(shareSale('0.01', [leg('main'), leg('main')])).toEqual(['0.01', '0.00'])
    expect(shareSale(null, [leg('main')])).toEqual([null])
  })
})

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
  it('fiyatsız iş varsa ve ağırlıkların hepsi belliyse maliyet ağırlığa göre bölünür', () => {
    expect(tripResult(['9000', null], '4000', null, ['1000', '3000']).shares.map((s) => s.cost)).toEqual(['1000.00', '3000.00'])
    expect(tripResult(['9000', null], '4000', null, ['1000', null]).shares.map((s) => s.cost)).toEqual(['4000.00', '0.00'])
  })
  it('ek ücret yalnızca yazıldığı işin gelirine eklenir, maliyetin bölüşümünü değiştirmez', () => {
    expect(tripResult(['10000', '10000'], '12000', null, [], ['2000', '0'])).toMatchObject({ revenue: '22000.00', profit: '10000.00', shares: [{ cost: '6000.00', profit: '6000.00' }, { cost: '6000.00', profit: '4000.00' }] })
  })
  it('depoda bekleme ücreti ücretsiz günü düşer, eksiye inmez', () => {
    expect(storageFee('2027-02-26', '2027-03-03', 2, 10, '12.50')).toEqual({ days: 3, amount: '375.00' })
    expect(storageFee('2027-03-01', '2027-03-01', 2, 10, '12.50')).toEqual({ days: 0, amount: '0.00' })
    expect(addDays('2027-02-26', 7)).toBe('2027-03-05')
  })
  it('hat fiyatında en ayrıntılı yer, sonra araç, sonra en yeni fiyat seçilir', () => {
    const rate = (loadPlace: string, price: string, more = {}) => ({ loadPlace, unloadPlace: 'İzmir', body: null, basis: 'trip' as const, price, validFrom: '2026-01-01', validTo: null, ...more })
    const job = { loadPlace: 'Gebze, KOCAELİ', unloadPlace: 'Bornova, İzmir', body: 'semi', loadOn: '2027-01-10', weightKg: '12500', pallets: 20 }
    const general = [rate('Kocaeli', '100'), rate('Kocaeli', '110', { validFrom: '2027-01-01' }), rate('Kocaeli', '900', { validFrom: '2027-02-01' }), rate('Kocaeli', '800', { validTo: '2026-12-31', validFrom: '2026-06-01' }), rate('Bursa', '700')]
    expect(pickRate(general, job)?.price).toBe('110')
    expect(pickRate([...general, rate('Kocaeli', '120', { body: 'semi' }), rate('Kocaeli', '130', { body: 'van' })], job)?.price).toBe('120')
    expect(pickRate([...general, rate('Kocaeli', '120', { body: 'semi' }), rate('Gebze, Kocaeli', '140')], job)?.price).toBe('140')
    expect(rateAmount(rate('x', '850.50', { basis: 'ton' }), job)).toBe('10631.25')
    expect(rateAmount(rate('x', '450', { basis: 'pallet' }), job)).toBe('9000.00')
    expect(rateAmount(rate('x', '450', { basis: 'ton' }), { weightKg: null, pallets: 3 })).toBeNull()
  })
  it('düzenli iş yalnızca seçilen, aralıktaki ve henüz açılmamış günlerde açılır', () => {
    // 2027-01-04 pazartesi
    const plan = { weekdays: new Set([1, 3, 5]), leadDays: 7, startsOn: '2027-01-01', endsOn: null, openedUntil: null }
    expect(dueDays(plan, '2027-01-04')).toEqual(['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11'])
    expect(dueDays({ ...plan, openedUntil: '2027-01-06', endsOn: '2027-01-10' }, '2027-01-04')).toEqual(['2027-01-08'])
    expect(dueDays({ ...plan, startsOn: '2027-01-11' }, '2027-01-04')).toEqual(['2027-01-11'])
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
