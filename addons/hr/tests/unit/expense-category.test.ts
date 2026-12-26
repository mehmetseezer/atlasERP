/** Masraf türleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readExpenseCategoryInput } from '../../application/expense-category.ts'
import { DefaultExpenseCategories } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek masraf türü', receiptRequired: true, dailyLimit: '12,5', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readExpenseCategoryInput(r)
  return { value, issues: r.issues }
}

describe('hr · Masraf türü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultExpenseCategories) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultExpenseCategories.map((s) => s.code)).size).toBe(DefaultExpenseCategories.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, dailyLimit: '12,5' }).value.dailyLimit).toBe('12.5')
    expect(read({ ...VALID, dailyLimit: 'abc' }).issues.map((i) => i.path)).toContain('dailyLimit')
  })
})
