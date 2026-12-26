/** Masraf talepleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readExpenseLines } from '../../application/expense-line.ts'
import { expenseTotals, expenseProblems } from '../../domain/expense.ts'

const LINE = { spentOn: '2026-01-31', categoryId: 'kayit-1', description: 'Örnek açıklama', receiptNo: 'Örnek fiş ya da fatura no', taxAmount: '2', amount: '2' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readExpenseLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('hr · Masraf talebi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.spentOn', 'lines.1.categoryId', 'lines.1.amount']))
  })

  it('tutar ve toplamlar', () => {
    expect(expenseTotals([LINE, LINE])).toEqual({ taxAmountTotal: '4.00', amountTotal: '4.00' })
  })

  it('satırsız belge tam değildir', () => {
    expect(expenseProblems([])).toHaveLength(1)
    expect(expenseProblems([LINE])).toEqual([])
  })
})
