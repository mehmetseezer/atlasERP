/** Adaylar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readLeadInput } from '../../application/lead.ts'
import { LeadMachine } from '../../contracts/index.ts'

const VALID = { title: 'Örnek konu', companyName: 'Örnek şirket', contactName: 'Örnek kişi', email: 'Örnek e-posta', phone: 'Örnek telefon', industry: 'manufacturing', companySize: 'micro', message: 'Örnek talep', taxNumber: 'Örnek vergi no', taxOfficeId: 'kayit-1', sourceId: 'kayit-1', campaignId: 'kayit-1', ownerId: 'kayit-1', score: 3, consentMarketing: true, disqualifyReason: 'Örnek eleme nedeni', partnerId: 'kayit-1', opportunityId: 'kayit-1', stageId: 'kayit-1' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readLeadInput(r)
  return { value, issues: r.issues }
}

describe('crm · Aday girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['title', 'companyName']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, industry: 'listede-yok!' }).issues.map((i) => i.path)).toContain('industry')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = LeadMachine.states.map((s) => s.id) as string[]
    expect(LeadMachine.initial).toBe(ids[0])
    for (const t of LeadMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
