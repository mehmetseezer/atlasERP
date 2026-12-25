/** Personeller girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readEmployeeInput } from '../../application/employee.ts'

const VALID = { firstName: 'Örnek ad', lastName: 'Örnek soyad', birthDate: '2026-01-31', gender: 'female', maritalStatus: 'single', childrenCount: 3, email: 'Örnek e-posta', phone: 'Örnek telefon', address: 'Örnek adres', emergencyName: 'Örnek acil durumda aranacak kişi', emergencyPhone: 'Örnek acil durum telefonu', userId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readEmployeeInput(r)
  return { value, issues: r.issues }
}

describe('hr · Personel girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['firstName', 'lastName', 'birthDate']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, gender: 'listede-yok!' }).issues.map((i) => i.path)).toContain('gender')
  })
})
