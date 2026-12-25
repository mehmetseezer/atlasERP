/** Biletler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTicketInput } from '../../application/ticket.ts'
import { TicketMachine } from '../../contracts/index.ts'

const VALID = { subject: 'Örnek konu', description: 'Örnek açıklama', channel: 'email', partnerId: 'kayit-1', requesterName: 'Örnek talep eden', requesterEmail: 'ayse@ornek.com', categoryId: 'kayit-1', priority: 'low', teamId: 'kayit-1', assigneeId: 'kayit-1', tags: 'Örnek etiketler', relatedTicketId: 'kayit-1' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTicketInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Bilet girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['subject', 'channel']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, channel: 'listede-yok!' }).issues.map((i) => i.path)).toContain('channel')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = TicketMachine.states.map((s) => s.id) as string[]
    expect(TicketMachine.initial).toBe(ids[0])
    for (const t of TicketMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
