/** Hasar ve eksik mal girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readClaimInput } from '../../application/claim.ts'
import { ClaimMachine } from '../../contracts/index.ts'

const VALID = { orderId: 'kayit-1', kind: 'damaged', foundOn: '2026-01-31', description: 'Örnek açıklama', claimAmount: '12,5', agreedAmount: '12,5', liable: 'unknown', recoverAmount: '12,5', policyNo: 'Örnek sigorta dosya no', ownerId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readClaimInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Hasar kaydı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['orderId', 'kind', 'foundOn', 'description', 'liable', 'ownerId']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, claimAmount: '12,5' }).value.claimAmount).toBe('12.5')
    expect(read({ ...VALID, claimAmount: 'abc' }).issues.map((i) => i.path)).toContain('claimAmount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ClaimMachine.states.map((s) => s.id) as string[]
    expect(ClaimMachine.initial).toBe(ids[0])
    for (const t of ClaimMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
