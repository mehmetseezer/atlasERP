/** İskonto anlaşmaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDiscountAgreementInput } from '../../application/discount-agreement.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', customerScope: 'all', partnerGroupId: 'kayit-1', customerId: 'kayit-1', productScope: 'all', categoryId: 'kayit-1', variantId: 'kayit-1', percent: '12,5', minQty: '12,5', minAmount: '12,5', validFrom: '2026-01-31', validTo: '2026-01-31', stackable: true, active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDiscountAgreementInput(r)
  return { value, issues: r.issues }
}

describe('sales · İskonto anlaşması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'customerScope', 'productScope', 'percent']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, percent: '12,5' }).value.percent).toBe('12.5')
    expect(read({ ...VALID, percent: 'abc' }).issues.map((i) => i.path)).toContain('percent')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, customerScope: 'listede-yok!' }).issues.map((i) => i.path)).toContain('customerScope')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, percent: '101' }).issues.map((i) => i.path)).toContain('percent')
  })
})
