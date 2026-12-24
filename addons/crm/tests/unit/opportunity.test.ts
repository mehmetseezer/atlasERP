/** Fırsatlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOpportunityInput } from '../../application/opportunity.ts'
import { OpportunityMachine } from '../../contracts/index.ts'

const VALID = { name: 'Örnek ad', partnerId: 'kayit-1', stageId: 'kayit-1', expectedRevenue: '12,5', expectedClose: '2026-01-31', probability: 3, ownerId: 'kayit-1', campaignId: 'kayit-1', quotationId: 'kayit-1', lostReasonId: 'kayit-1', lostNote: 'Örnek kayıp notu' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readOpportunityInput(r)
  return { value, issues: r.issues }
}

describe('crm · Fırsat girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'partnerId', 'stageId']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, expectedRevenue: '12,5' }).value.expectedRevenue).toBe('12.5')
    expect(read({ ...VALID, expectedRevenue: 'abc' }).issues.map((i) => i.path)).toContain('expectedRevenue')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = OpportunityMachine.states.map((s) => s.id) as string[]
    expect(OpportunityMachine.initial).toBe(ids[0])
    for (const t of OpportunityMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
