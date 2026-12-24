/** Kampanyalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCampaignInput } from '../../application/campaign.ts'
import { CampaignMachine } from '../../contracts/index.ts'

const VALID = { name: 'Örnek ad', channel: 'email', startsOn: '2026-01-31', endsOn: '2026-01-31', budget: '12,5' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCampaignInput(r)
  return { value, issues: r.issues }
}

describe('crm · Kampanya girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'channel']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, budget: '12,5' }).value.budget).toBe('12.5')
    expect(read({ ...VALID, budget: 'abc' }).issues.map((i) => i.path)).toContain('budget')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, channel: 'listede-yok!' }).issues.map((i) => i.path)).toContain('channel')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = CampaignMachine.states.map((s) => s.id) as string[]
    expect(CampaignMachine.initial).toBe(ids[0])
    for (const t of CampaignMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
