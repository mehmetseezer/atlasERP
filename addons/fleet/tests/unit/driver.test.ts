/** Sürücüler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDriverInput } from '../../application/driver.ts'

const VALID = { name: 'Örnek ad soyad', employeeId: 'Örnek personel', userId: 'kayit-1', phone: 'Örnek telefon', licenseClass: 'M', licenseValidTo: '2026-01-31', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDriverInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Sürücü girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, licenseClass: 'listede-yok!' }).issues.map((i) => i.path)).toContain('licenseClass')
  })
})
