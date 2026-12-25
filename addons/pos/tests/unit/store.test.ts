/** Mağazalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readStoreInput } from '../../application/store.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', warehouseId: 'kayit-1', pricelistId: 'kayit-1', customerId: 'kayit-1', managerId: 'kayit-1', technicalUserId: 'kayit-1', address: 'Örnek adres', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readStoreInput(r)
  return { value, issues: r.issues }
}

describe('pos · Mağaza girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'warehouseId', 'pricelistId', 'customerId']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
