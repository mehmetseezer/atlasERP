/** helpdesk.ticket-closed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTicketClosedV1 } from '../../contracts/events/ticket-closed.v1.ts'

describe('helpdesk.ticket-closed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTicketClosedV1({ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' })).toEqual({ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTicketClosedV1({ ...{ ticketId: 'Örnek Bilet', partnerId: 'Örnek Müşteri' }, ticketId: undefined })).toThrow()
  })
})
