/** Nakliyeciler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCarrierInput } from '../../application/carrier.ts'

const VALID = { partnerId: 'kayit-1', name: 'Örnek ad', kind: 'company', licence: 'K1', licenceNo: 'Örnek yetki belgesi no', contactName: 'Örnek aranacak kişi', phone: '+90 212 555 00 00', regions: 'Örnek çalıştığı bölgeler', active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCarrierInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Nakliyeci girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['partnerId', 'name', 'kind']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })
})
