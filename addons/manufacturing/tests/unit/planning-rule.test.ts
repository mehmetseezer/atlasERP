/** Planlama kuralları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readPlanningRuleInput } from '../../application/planning-rule.ts'

const VALID = { variantId: 'kayit-1', warehouseId: 'kayit-1', procurement: 'auto', method: 'lot_for_lot', fixedQty: '12,5', periodDays: 3, minQty: '12,5', multipleQty: '12,5', maxQty: '12,5', safetyStock: '12,5', maxStock: '12,5', leadDays: 3, marginDays: 3, active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readPlanningRuleInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · Planlama kuralı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['variantId', 'procurement', 'method']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, fixedQty: '12,5' }).value.fixedQty).toBe('12.5')
    expect(read({ ...VALID, fixedQty: 'abc' }).issues.map((i) => i.path)).toContain('fixedQty')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, procurement: 'listede-yok!' }).issues.map((i) => i.path)).toContain('procurement')
  })

  it('parti kuralının gerektirdiği alan yoksa ya da miktarlar çelişiyorsa hata verir', () => {
    const paths = (over: Record<string, unknown>) => read({ variantId: 'kayit-1', procurement: 'auto', method: 'lot_for_lot', ...over }).issues.map((i) => i.path)
    expect(paths({ method: 'fixed' })).toEqual(['fixedQty'])
    expect(paths({ method: 'period' })).toEqual(['periodDays'])
    expect(paths({ method: 'min_max', safetyStock: '10', maxStock: '10' })).toEqual(['maxStock'])
    expect(paths({ minQty: '20', maxQty: '10' })).toEqual(['maxQty'])
    expect(paths({ multipleQty: '20', maxQty: '10' })).toEqual(['maxQty'])
    expect(paths({ method: 'min_max', safetyStock: '10', maxStock: '40' })).toEqual([])
  })
})
