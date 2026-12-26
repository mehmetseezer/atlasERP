/** Belge zorunlulukları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDocumentRequirementInput } from '../../application/document-requirement.ts'

const VALID = { typeId: 'kayit-1', positionId: 'kayit-1' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDocumentRequirementInput(r)
  return { value, issues: r.issues }
}

describe('hr · Belge zorunluluğu girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['typeId', 'positionId']))
  })
})
