/** Personel belgeleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readEmployeeDocumentInput } from '../../application/employee-document.ts'

const VALID = { employeeId: 'kayit-1', typeId: 'kayit-1', documentNo: 'Örnek belge no', issuedOn: '2026-01-31', validUntil: '2026-01-31', responsibleUserId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readEmployeeDocumentInput(r)
  return { value, issues: r.issues }
}

describe('hr · Personel belgesi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'typeId', 'issuedOn']))
  })
})
