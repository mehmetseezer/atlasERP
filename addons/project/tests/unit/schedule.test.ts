/** Bağımlılık, hakediş ve kapasite hesapları. */
import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { marginOf } from '../../application/profitability.ts'
import { weekLoads, type CapacityInput } from '../../domain/capacity.ts'
import { comparePercent, progressAmounts, withMarkup } from '../../domain/progress.ts'
import { closesLoop, isLate, shiftPlan } from '../../domain/schedule.ts'

const link = (from: string, to: string, lagDays = 0) => ({ from, to, lagDays })
const task = (id: string, start: string | null, end: string | null) => ({ id, start, end })

describe('görev bağımlılığı', () => {
  it('zinciri kendisine döndüren bağı yakalar', () => {
    const links = [link('a', 'b'), link('b', 'c')]
    expect(closesLoop(links, 'c', 'a')).toBe(true)
    expect(closesLoop(links, 'a', 'c')).toBe(false)
    expect(closesLoop([], 'a', 'a')).toBe(true)
  })

  it('ardıl, öncülün bitişinin ertesi günü başlayabilir; bekleme günü eklenir', () => {
    const a = task('a', '2026-03-02', '2026-03-04')
    expect(isLate(link('a', 'b'), a, task('b', '2026-03-05', null))).toBe(false)
    expect(isLate(link('a', 'b'), a, task('b', '2026-03-04', null))).toBe(true)
    expect(isLate(link('a', 'b', 2), a, task('b', '2026-03-06', null))).toBe(true)
    expect(isLate(link('a', 'b'), a, task('b', null, null))).toBe(false)
  })

  it('plan süreleri koruyarak zincir boyunca ileri kayar, biten görev yerinde kalır', () => {
    const tasks = [task('c', '2026-03-05', '2026-03-06'), task('a', '2026-03-02', '2026-03-06'), task('b', '2026-03-04', '2026-03-05'), task('d', '2026-03-20', '2026-03-21')]
    const links = [link('a', 'b'), link('b', 'c', 1), link('a', 'd')]
    expect(shiftPlan(tasks, links)).toEqual([task('c', '2026-03-10', '2026-03-11'), task('b', '2026-03-07', '2026-03-08')])
    expect(shiftPlan(tasks, links, new Set(['b']))).toEqual([task('c', '2026-03-07', '2026-03-08')])
  })
})

describe('hakediş ve masraf tutarı', () => {
  it('kabul 3: 1.000.000 sözleşmede %25 sonrası %40, 150.000 olur', () => {
    const first = progressAmounts('1000000', '25', null, 'TRY')
    expect(first.current).toBe('250000.00')
    expect(progressAmounts('1000000', '40', first.cumulative, 'TRY')).toEqual({ cumulative: '400000.00', previous: '250000.00', current: '150000.00' })
    expect(comparePercent('40.0', '40')).toBe(0)
  })

  it('son hakediş küsuratı kapatır: birikimli toplam sözleşme bedelidir', () => {
    const a = progressAmounts('100', '33.3333', null, 'TRY')
    const b = progressAmounts('100', '100', a.cumulative, 'TRY')
    expect(Money.parse(a.current, 'TRY').add(Money.parse(b.current, 'TRY')).toDecimalString()).toBe('100.00')
  })

  it('masrafa kâr yüzdesi eklenir', () => {
    expect(withMarkup('1000', '12.5', 'TRY').toDecimalString()).toBe('1125.00')
    expect(withMarkup('1000', null, 'TRY').toDecimalString()).toBe('1000.00')
  })

  it('kâr oranı tek ondalıktır; gelir yoksa hesaplanmaz', () => {
    const m = (v: string) => Money.parse(v, 'TRY')
    expect(marginOf(m('250'), m('1000'))).toBe('25.0')
    expect(marginOf(m('-5'), m('1000'))).toBe('-0.5')
    expect(marginOf(m('-5'), m('0'))).toBeNull()
  })
})

describe('kapasite', () => {
  const H = 10_000
  const input: CapacityInput = { today: '2026-03-04', weeks: ['2026-03-02', '2026-03-09'], weekly: 45 * H, work: new Map(), absent: new Map() }
  const work = (remaining: number, start: string | null, end: string | null) => ({ userId: 'u', remaining: remaining * H, start, end })

  it('kalan süre bugünden bitişe kadarki iş günlerine dağılır', () => {
    // 4, 5, 6 ve 9, 10 Mart: beş iş günü
    const [first, second] = weekLoads('u', [work(20, '2026-03-02', '2026-03-10')], input)
    expect([first!.load, second!.load]).toEqual([12 * H, 8 * H])
    expect(first!.capacity).toBe(45 * H)
  })

  it('bitişi geçmiş iş bu haftadadır; tatil ve izin kapasiteyi düşürür', () => {
    const plan = { ...input, work: new Map([['2026-03-05', 0]]), absent: new Map([['2026-03-06', ['u']]]) }
    const [first] = weekLoads('u', [work(9, '2026-02-01', '2026-02-10')], plan)
    expect(first).toEqual({ capacity: 27 * H, load: 9 * H, leaveDays: 1 })
  })
})
