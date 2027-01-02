/** Hat fiyatları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readRateInput } from '../../application/rate.ts'

const VALID = { customerId: 'kayit-1', loadPlace: 'Örnek nereden', unloadPlace: 'Örnek nereye', body: 'van', basis: 'trip', price: '12,5', validFrom: '2026-01-31', validTo: '2026-01-31', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readRateInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Hat fiyatı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['customerId', 'loadPlace', 'unloadPlace', 'basis', 'price', 'validFrom']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, price: '12,5' }).value.price).toBe('12.5')
    expect(read({ ...VALID, price: 'abc' }).issues.map((i) => i.path)).toContain('price')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, body: 'listede-yok!' }).issues.map((i) => i.path)).toContain('body')
  })
})
