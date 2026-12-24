/** crm.lead-converted.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseLeadConvertedV1 } from '../../contracts/events/lead-converted.v1.ts'

describe('crm.lead-converted.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseLeadConvertedV1({ leadId: 'Örnek Kayıt', partnerId: 'kayit-1', opportunityId: 'kayit-1' })).toEqual({ leadId: 'Örnek Kayıt', partnerId: 'kayit-1', opportunityId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseLeadConvertedV1({ ...{ leadId: 'Örnek Kayıt', partnerId: 'kayit-1', opportunityId: 'kayit-1' }, leadId: undefined })).toThrow()
  })
})
