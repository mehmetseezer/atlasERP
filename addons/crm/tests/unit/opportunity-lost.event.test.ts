/** crm.opportunity-lost.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseOpportunityLostV1 } from '../../contracts/events/opportunity-lost.v1.ts'

describe('crm.opportunity-lost.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseOpportunityLostV1({ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5', lostReasonId: 'kayit-1' })).toEqual({ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5', lostReasonId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseOpportunityLostV1({ ...{ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5', lostReasonId: 'kayit-1' }, opportunityId: undefined })).toThrow()
  })
})
