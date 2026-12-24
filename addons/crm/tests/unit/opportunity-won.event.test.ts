/** crm.opportunity-won.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseOpportunityWonV1 } from '../../contracts/events/opportunity-won.v1.ts'

describe('crm.opportunity-won.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseOpportunityWonV1({ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5' })).toEqual({ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseOpportunityWonV1({ ...{ opportunityId: 'Örnek Kayıt', partnerId: 'kayit-1', expectedRevenue: '12.5' }, opportunityId: undefined })).toThrow()
  })
})
