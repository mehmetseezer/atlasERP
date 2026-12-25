/** Kasiyer yetkileri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCashierInput } from '../../application/cashier.ts'

const VALID = { storeId: 'kayit-1', userId: 'kayit-1', role: 'cashier', discountLimit: '12,5' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCashierInput(r)
  return { value, issues: r.issues }
}

describe('pos · Kasiyer yetkisi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['storeId', 'userId', 'role']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, discountLimit: '12,5' }).value.discountLimit).toBe('12.5')
    expect(read({ ...VALID, discountLimit: 'abc' }).issues.map((i) => i.path)).toContain('discountLimit')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, role: 'listede-yok!' }).issues.map((i) => i.path)).toContain('role')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, discountLimit: '101' }).issues.map((i) => i.path)).toContain('discountLimit')
  })
})
