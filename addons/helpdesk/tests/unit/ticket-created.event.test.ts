/** helpdesk.ticket-created.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseTicketCreatedV1 } from '../../contracts/events/ticket-created.v1.ts'

describe('helpdesk.ticket-created.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseTicketCreatedV1({ ticketId: 'Örnek Kayıt', number: 'Örnek Bilet no', channel: 'email', partnerId: 'kayit-1', priority: 'low' })).toEqual({ ticketId: 'Örnek Kayıt', number: 'Örnek Bilet no', channel: 'email', partnerId: 'kayit-1', priority: 'low' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseTicketCreatedV1({ ...{ ticketId: 'Örnek Kayıt', number: 'Örnek Bilet no', channel: 'email', partnerId: 'kayit-1', priority: 'low' }, ticketId: undefined })).toThrow()
  })
})
