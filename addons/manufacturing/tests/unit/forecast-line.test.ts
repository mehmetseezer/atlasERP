/** Satış tahminleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readForecastLines } from '../../application/forecast-line.ts'
import { forecastProblems } from '../../domain/forecast.ts'

const LINE = { period: '2027-03', qty: '2' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readForecastLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('manufacturing · Satış tahmini satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.period', 'lines.1.qty']))
  })

  it('satırsız belge tam değildir', () => {
    expect(forecastProblems([])).toHaveLength(1)
    expect(forecastProblems([LINE])).toEqual([])
  })
})
