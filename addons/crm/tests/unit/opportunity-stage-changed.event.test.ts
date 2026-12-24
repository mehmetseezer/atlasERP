/** crm.opportunity-stage-changed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseOpportunityStageChangedV1 } from '../../contracts/events/opportunity-stage-changed.v1.ts'

describe('crm.opportunity-stage-changed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseOpportunityStageChangedV1({ opportunityId: 'Örnek Kayıt', from: 'kayit-1', to: 'kayit-1' })).toEqual({ opportunityId: 'Örnek Kayıt', from: 'kayit-1', to: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseOpportunityStageChangedV1({ ...{ opportunityId: 'Örnek Kayıt', from: 'kayit-1', to: 'kayit-1' }, opportunityId: undefined })).toThrow()
  })
})
