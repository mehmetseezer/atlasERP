/** Seferler: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTripLines } from '../../application/trip-line.ts'
import { tripTotals, tripProblems } from '../../domain/trip.ts'

const LINE = { kind: 'fuel', description: 'Örnek açıklama', amount: '2' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readTripLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('logistics · Sefer satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.kind', 'lines.1.amount']))
  })

  it('tutar ve toplamlar', () => {
    expect(tripTotals([LINE, { ...LINE, paidBy: 'carrier' }])).toEqual({ amountTotal: '4.0000', carrierExtra: '2.0000' })
  })

  it('satırsız belge tam değildir', () => {
    expect(tripProblems([])).toHaveLength(1)
    expect(tripProblems([LINE])).toEqual([])
  })
})
