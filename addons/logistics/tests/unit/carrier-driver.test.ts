/** Dış şoförler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCarrierDriverInput } from '../../application/carrier-driver.ts'

const VALID = { name: 'Örnek ad soyad', carrierId: 'kayit-1', nationalId: '10000000146', phone: '+90 212 555 00 00', licenceClass: 'B', active: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCarrierDriverInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Dış şoför girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'carrierId']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, licenceClass: 'listede-yok!' }).issues.map((i) => i.path)).toContain('licenceClass')
  })

  it('gizli alan biçimini denetler, maskeli değeri geçirir', () => {
    expect(read({ ...VALID, nationalId: '123' }).issues.map((i) => i.path)).toContain('nationalId')
    expect(read({ ...VALID, nationalId: '*********46' }).issues).toEqual([])
  })
})
