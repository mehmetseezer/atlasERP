/** Amortisman planı (Modül Kitapçığı assets, iş kuralları 1 ve 2; kabul 1 ve 2). */
import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { decliningRate, periodsBetween, planDepreciation, prorataBlocker, type PlanInput } from '../../domain/depreciation.ts'

const tl = (text: string) => Money.parse(text, 'TRY')
const plan = (over: Partial<PlanInput> = {}) =>
  planDepreciation({ cost: tl('120000'), salvage: tl('0'), method: 'straight', lifeMonths: 60, maxRate: '50', start: '2026-01', posted: [], ...over })
const text = (m: Money) => m.toDecimalString()
const years = (lines: ReturnType<typeof plan>) => {
  const out: Record<string, Money> = {}
  for (const l of lines) out[l.period.slice(0, 4)] = (out[l.period.slice(0, 4)] ?? tl('0')).add(l.amount)
  return Object.fromEntries(Object.entries(out).map(([y, m]) => [y, text(m)]))
}

describe('assets · amortisman planı', () => {
  it('kabul 1: 120.000 TL, 5 yıl, normal yöntem: ayda 2.000, yılda 24.000', () => {
    const lines = plan()
    expect(lines).toHaveLength(60)
    expect(new Set(lines.map((l) => text(l.amount)))).toEqual(new Set(['2000.00']))
    expect(years(lines)).toEqual({ 2026: '24000.00', 2027: '24000.00', 2028: '24000.00', 2029: '24000.00', 2030: '24000.00' })
    expect(text(lines.at(-1)!.bookValue)).toBe('0.00')
  })

  it('kabul 2: azalan bakiyeler: oran iki kat, son yıl net defter değeri sıfırlanır', () => {
    const lines = plan({ method: 'declining' })
    expect(years(lines)).toEqual({ 2026: '48000.00', 2027: '28800.00', 2028: '17280.00', 2029: '10368.00', 2030: '15552.00' })
    expect(text(lines.at(-1)!.bookValue)).toBe('0.00')
  })

  it('azalan bakiyeler oranı üst sınırı aşmaz ve ömür tam yıl olmalıdır', () => {
    expect(decliningRate(36, '50')).toEqual({ numerator: 5000, denominator: 10000 })
    expect(decliningRate(48, '50')).toEqual({ numerator: 24, denominator: 48 })
    expect(years(plan({ method: 'declining', lifeMonths: 36 }))).toEqual({ 2026: '60000.00', 2027: '30000.00', 2028: '30000.00' })
    expect(() => plan({ method: 'declining', lifeMonths: 40 })).toThrow(/tam yıl/)
  })

  it('yıl içinde kullanıma alınan kıymette biriken aylar ilk döneme yazılır, yıl tamdır', () => {
    const lines = plan({ start: '2026-07' })
    expect(lines[0]).toMatchObject({ period: '2026-07' })
    expect(text(lines[0]!.amount)).toBe('14000.00')
    expect(text(lines[1]!.amount)).toBe('2000.00')
    expect(years(lines)['2026']).toBe('24000.00')
    expect(lines.at(-1)!.period).toBe('2030-12')
  })

  it('ömrü yıl içinde dolan kıymetin tamamı kullanıma alındığı döneme yazılır', () => {
    const lines = plan({ start: '2026-07', lifeMonths: 6 })
    expect(lines.map((l) => [l.period, text(l.amount)])).toEqual([['2026-07', '120000.00']])
  })

  it('hurda değeri ayrılmaz; kuruş kaybolmaz', () => {
    const lines = plan({ cost: tl('1000'), salvage: tl('0.01'), lifeMonths: 36 })
    expect(text(lines.at(-1)!.accumulated)).toBe('999.99')
    expect(text(lines.at(-1)!.bookValue)).toBe('0.01')
  })

  it('kesinleşmiş aylar değişmez, kalan değer yeni ömrün kalan aylarına yayılır', () => {
    const posted = periodsBetween('2026-01', '2026-12').map((period) => ({ period, amount: tl('2000') }))
    const lines = plan({ posted, lifeMonths: 36 })
    expect(lines[0]).toMatchObject({ period: '2027-01' })
    expect(lines).toHaveLength(24)
    expect(text(lines[0]!.amount)).toBe('4000.00')
    expect(text(lines.at(-1)!.accumulated)).toBe('120000.00')
    expect(() => plan({ posted, lifeMonths: 12 })).toThrow(/12 aydan uzun/)
    expect(() => plan({ posted, salvage: tl('100000') })).toThrow(/Hurda değeri/)
  })

  it('azalan bakiyelerde yıl ortasındaki yeniden plan yılın toplamını korur', () => {
    const full = plan({ method: 'declining' })
    const posted = full.slice(0, 17).map(({ period, amount }) => ({ period, amount }))
    expect(plan({ method: 'declining', posted }).map((l) => text(l.accumulated))).toEqual(full.slice(17).map((l) => text(l.accumulated)))
  })

  it('binek otomobil yıl içinde kullanıma alınamaz; ocakta kıst ile tam yıl aynıdır', () => {
    expect(prorataBlocker(true, '2026-03-15')).toMatch(/kıst amortisman/)
    expect(prorataBlocker(true, '2026-01-20')).toBeUndefined()
    expect(prorataBlocker(false, '2026-03-15')).toBeUndefined()
  })
})
