/** Fırsatlar: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOpportunityLines } from '../../application/opportunity-line.ts'
import { opportunityLineAmount, opportunityTotals, opportunityProblems } from '../../domain/opportunity.ts'

const LINE = { variantId: 'kayit-1', qty: '2', unitPrice: '10.25' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readOpportunityLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('crm · Fırsat satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.variantId', 'lines.1.qty', 'lines.1.unitPrice']))
  })

  it('tutar ve toplamlar', () => {
    expect(opportunityLineAmount(LINE)).toBe('20.50')
    expect(opportunityTotals([LINE, LINE])).toEqual({ amountTotal: '41.00' })
  })

  it('satırsız belge tam değildir', () => {
    expect(opportunityProblems([])).toHaveLength(1)
    expect(opportunityProblems([LINE])).toEqual([])
  })
})
