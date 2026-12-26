/** Satış hedefleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTargetLines } from '../../application/target-line.ts'
import { targetProblems } from '../../domain/target.ts'

const LINE = { month: 2, revenue: '2' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readTargetLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('sales · Satış hedefi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.month', 'lines.1.revenue']))
  })

  it('satırsız belge tam değildir', () => {
    expect(targetProblems([])).toHaveLength(1)
    expect(targetProblems([LINE])).toEqual([])
  })
})
