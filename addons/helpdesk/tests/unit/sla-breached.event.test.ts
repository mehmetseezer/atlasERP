/** helpdesk.sla-breached.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseSlaBreachedV1 } from '../../contracts/events/sla-breached.v1.ts'

describe('helpdesk.sla-breached.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseSlaBreachedV1({ ticketId: 'Örnek Bilet', target: 'Örnek Hedef', dueAt: 'Örnek Hedef zamanı' })).toEqual({ ticketId: 'Örnek Bilet', target: 'Örnek Hedef', dueAt: 'Örnek Hedef zamanı' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseSlaBreachedV1({ ...{ ticketId: 'Örnek Bilet', target: 'Örnek Hedef', dueAt: 'Örnek Hedef zamanı' }, ticketId: undefined })).toThrow()
  })
})
