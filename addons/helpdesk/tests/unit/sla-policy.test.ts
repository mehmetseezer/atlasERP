/** SLA politikaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSlaPolicyInput } from '../../application/sla-policy.ts'
import { DefaultSlaPolicies } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek politika adı', priority: 'low', categoryId: 'kayit-1', partnerGroupId: 'kayit-1', firstResponseMinutes: 3, resolutionMinutes: 3, aroundTheClock: true, pauseOnPending: true, active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readSlaPolicyInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · SLA politikası girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'firstResponseMinutes', 'resolutionMinutes']))
  })

  it('hazır kayıtlar doğrulamadan geçer, kodları tekrar etmez', () => {
    for (const seed of DefaultSlaPolicies) expect(read(seed).issues).toEqual([])
    expect(new Set(DefaultSlaPolicies.map((s) => s.code)).size).toBe(DefaultSlaPolicies.length)
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, priority: 'listede-yok!' }).issues.map((i) => i.path)).toContain('priority')
  })
})
