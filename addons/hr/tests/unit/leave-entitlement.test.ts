/** İzin hak edişleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readLeaveEntitlementInput } from '../../application/leave-entitlement.ts'

const VALID = { employeeId: 'kayit-1', typeId: 'kayit-1', grantedOn: '2026-01-31', days: '12,5', source: 'seniority', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readLeaveEntitlementInput(r)
  return { value, issues: r.issues }
}

describe('hr · İzin hak edişi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'typeId', 'grantedOn', 'days']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, days: '12,5' }).value.days).toBe('12.5')
    expect(read({ ...VALID, days: 'abc' }).issues.map((i) => i.path)).toContain('days')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, source: 'listede-yok!' }).issues.map((i) => i.path)).toContain('source')
  })
})
