/** helpdesk.ticket-resolved.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTicketResolvedV1 } from '../../contracts/events/ticket-resolved.v1.ts'

describe('helpdesk.ticket-resolved.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTicketResolvedV1({ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' })).toEqual({ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTicketResolvedV1({ ...{ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' }, ticketId: undefined })).toThrow()
  })
})
