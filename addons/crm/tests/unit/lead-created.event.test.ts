/** crm.lead-created.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseLeadCreatedV1 } from '../../contracts/events/lead-created.v1.ts'

describe('crm.lead-created.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseLeadCreatedV1({ leadId: 'Örnek Kayıt', title: 'Örnek Konu', companyName: 'Örnek Şirket', email: 'Örnek E-posta', phone: 'Örnek Telefon', sourceId: 'kayit-1' })).toEqual({ leadId: 'Örnek Kayıt', title: 'Örnek Konu', companyName: 'Örnek Şirket', email: 'Örnek E-posta', phone: 'Örnek Telefon', sourceId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseLeadCreatedV1({ ...{ leadId: 'Örnek Kayıt', title: 'Örnek Konu', companyName: 'Örnek Şirket', email: 'Örnek E-posta', phone: 'Örnek Telefon', sourceId: 'kayit-1' }, leadId: undefined })).toThrow()
  })
})
