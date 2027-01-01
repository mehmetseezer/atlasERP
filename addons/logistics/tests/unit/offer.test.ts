/** Nakliyeci teklifleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOfferInput } from '../../application/offer.ts'
import { OfferMachine } from '../../contracts/index.ts'

const VALID = { orderId: 'kayit-1', carrierId: 'kayit-1', amount: '12,5', plate: 'Örnek plaka', availableOn: '2026-01-31', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readOfferInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Nakliyeci teklifi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['orderId', 'carrierId', 'amount']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = OfferMachine.states.map((s) => s.id) as string[]
    expect(OfferMachine.initial).toBe(ids[0])
    for (const t of OfferMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
