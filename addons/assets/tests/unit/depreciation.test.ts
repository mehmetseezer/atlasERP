/** Amortisman planı (Modül Kitapçığı assets, iş kuralları 1 ve 2; kabul 1 ve 2). */
import { describe, expect, it } from 'vitest'
import { Money } from '@atlas/kernel'
import { decliningRate, percentOf, periodsBetween, planDepreciation, type PlanInput } from '../../domain/depreciation.ts'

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

  it('kabul 3: 15 Mart edinilen kıymette ilk yıl on ay ayrılır, kalan pay son yıla eklenir', () => {
    const lines = plan({ start: '2026-03', prorata: true })
    expect(lines).toHaveLength(58)
    expect(years(lines)).toEqual({ '2026': '20000.00', '2027': '24000.00', '2028': '24000.00', '2029': '24000.00', '2030': '28000.00' })
    // Çalıştırma sürdükçe kalan plan değişmez.
    const posted = lines.slice(0, 7)
    expect(plan({ start: '2026-03', prorata: true, posted })).toEqual(lines.slice(7))
  })

  it('azalan bakiyelerde kıst: oranlar tam ayrılmış gibi işler, ayrılmayan pay son yılda gider yazılır', () => {
    const lines = plan({ start: '2026-07', prorata: true, method: 'declining' })
    // Tam yıl olsaydı: 48.000, 28.800, 17.280, 10.368, 15.552
    expect(years(lines)).toEqual({ '2026': '24000.00', '2027': '28800.00', '2028': '17280.00', '2029': '10368.00', '2030': '39552.00' })
    for (const at of [3, 9, 30, 50]) expect(plan({ start: '2026-07', prorata: true, method: 'declining', posted: lines.slice(0, at) }).map((l) => text(l.accumulated))).toEqual(lines.slice(at).map((l) => text(l.accumulated)))
  })

  it('ömrü bir yılı aşmayan kıymette kıst pay kalan aylara yazılır', () => {
    expect(years(plan({ start: '2026-10', prorata: true, lifeMonths: 12 }))).toEqual({ '2026': '120000.00' })
    expect(years(plan({ start: '2026-10', prorata: true, lifeMonths: 6 }))).toEqual({ '2026': '120000.00' })
  })

  it('değer artışı kalan ömre yayılır; kıst payı değişmez', () => {
    const lines = plan({ start: '2026-03', prorata: true })
    const posted = lines.slice(0, 10)
    const after = plan({ cost: tl('168000'), start: '2026-03', prorata: true, prorataBase: tl('120000'), posted })
    expect(years(after)).toEqual({ '2027': '36000.00', '2028': '36000.00', '2029': '36000.00', '2030': '40000.00' })
  })

  it('yeniden değerleme bedeli ve birikmişi aynı oranla artırır, plan artan net değeri ayırır', () => {
    const posted = plan().slice(0, 12)
    const after = plan({ cost: tl('150000'), accumulatedAdjustment: tl('6000'), posted })
    expect(after[0]).toMatchObject({ period: '2027-01' })
    expect(text(after[0]!.amount)).toBe('2500.00')
    expect([text(after[0]!.accumulated), text(after.at(-1)!.accumulated), text(after.at(-1)!.bookValue)]).toEqual(['32500.00', '150000.00', '0.00'])
  })

  it('ömrü bitmiş kıymete değer artışı, artışın yapıldığı aydan başlayarak ayrılır', () => {
    const posted = plan({ lifeMonths: 12 })
    const after = plan({ cost: tl('132000'), lifeMonths: 42, notBefore: '2028-07', posted })
    expect(after).toHaveLength(12)
    expect(after[0]).toMatchObject({ period: '2028-07' })
    expect(text(after[0]!.amount)).toBe('1000.00')
  })

  it('oran dört ondalığa kadar uygulanır', () => {
    expect(text(percentOf(tl('100000'), '27.83'))).toBe('27830.00')
    expect(text(percentOf(tl('100000'), '7.1234'))).toBe('7123.40')
    expect(text(percentOf(tl('100'), '100'))).toBe('100.00')
  })
})
