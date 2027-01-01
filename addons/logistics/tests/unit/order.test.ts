/** Taşıma işleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOrderInput } from '../../application/order.ts'
import { OrderMachine } from '../../contracts/index.ts'

const VALID = { customerId: 'kayit-1', customerRef: 'Örnek müşterinin referansı', saleAmount: '12,5', ownerId: 'kayit-1', loadPlace: 'Örnek il, ilçe', loadAddress: 'Örnek adres', loadOn: '2026-01-31', loadTime: '09:30', loadContact: 'Örnek yetkili ve telefon', unloadPlace: 'Örnek il, ilçe', unloadAddress: 'Örnek adres', unloadOn: '2026-01-31', unloadTime: '09:30', receiver: 'Örnek alıcı', receiverPhone: '+90 212 555 00 00', loadType: 'full', cargo: 'Örnek yük', weightKg: '12,5', pallets: 3, body: 'van', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readOrderInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Taşıma işi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['customerId', 'ownerId', 'loadPlace', 'loadOn', 'unloadPlace', 'loadType', 'cargo']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, saleAmount: '12,5' }).value.saleAmount).toBe('12.5')
    expect(read({ ...VALID, saleAmount: 'abc' }).issues.map((i) => i.path)).toContain('saleAmount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, loadType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('loadType')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = OrderMachine.states.map((s) => s.id) as string[]
    expect(OrderMachine.initial).toBe(ids[0])
    for (const t of OrderMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
