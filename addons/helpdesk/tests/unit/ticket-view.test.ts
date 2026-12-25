import { describe, expect, it } from 'vitest'
import type { TicketSlaDto } from '../../contracts/index.ts'
import { slaBadge } from '../../presentation/http/ticket-view.ts'

const NOW = new Date('2026-12-25T09:00:00.000Z')
const sla = (over: Partial<TicketSlaDto>): TicketSlaDto =>
  ({ policyName: 'Standart', firstResponseDue: '2026-12-25T10:30:00.000Z', resolutionDue: '2026-12-28T13:00:00.000Z', firstRespondedAt: null, resolvedAt: null, paused: false, firstResponseBreached: false, resolutionBreached: false, ...over }) as TicketSlaDto

describe('SLA rozeti', () => {
  it('çözülen bilet süresindedir, iptal edilende rozet çıkmaz', () => {
    const done = sla({ resolvedAt: '2026-12-25T08:00:00.000Z' })
    expect(slaBadge(done, 'resolved', NOW)).toEqual({ text: 'Süresinde', variant: 'success' })
    expect(slaBadge(done, 'cancelled', NOW)).toBeNull()
  })
  it('hedefi geçen açık bilet uyarılır', () => {
    expect(slaBadge(sla({}), 'new', NOW)?.variant).toBe('info')
    expect(slaBadge(sla({ firstResponseDue: '2026-12-25T08:59:00.000Z' }), 'new', NOW)).toEqual({ text: 'Süre aşıldı', variant: 'danger' })
  })
})
