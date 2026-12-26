/** Yeniden sipariş kuralları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readReorderRuleInput } from '../../application/reorder-rule.ts'

const VALID = { variantId: 'kayit-1', warehouseId: 'kayit-1', minQty: '12,5', maxQty: '12,5', multipleQty: '12,5', route: 'buy', leadDays: 3, active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readReorderRuleInput(r)
  return { value, issues: r.issues }
}

describe('stock · Yeniden sipariş kuralı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['variantId', 'warehouseId', 'minQty', 'maxQty', 'route']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, minQty: '12,5' }).value.minQty).toBe('12.5')
    expect(read({ ...VALID, minQty: 'abc' }).issues.map((i) => i.path)).toContain('minQty')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, route: 'listede-yok!' }).issues.map((i) => i.path)).toContain('route')
  })
})
