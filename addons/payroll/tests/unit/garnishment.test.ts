/** İcralar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readGarnishmentInput } from '../../application/garnishment.ts'

const VALID = { employeeId: 'kayit-1', kind: 'execution', fileNo: 'Örnek dosya no', office: 'Örnek icra dairesi', receivedOn: '2026-01-31', total: '12,5', monthlyAmount: '12,5', rate: '12,5', priority: 3, isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readGarnishmentInput(r)
  return { value, issues: r.issues }
}

describe('payroll · İcra girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'kind', 'fileNo', 'office', 'receivedOn', 'priority']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })

  it('sınırın dışındaki değeri reddeder', () => {
    expect(read({ ...VALID, rate: '101' }).issues.map((i) => i.path)).toContain('rate')
  })
})
