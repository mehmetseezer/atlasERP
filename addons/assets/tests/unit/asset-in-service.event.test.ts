/** assets.asset-in-service.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseAssetInServiceV1 } from '../../contracts/events/asset-in-service.v1.ts'

describe('assets.asset-in-service.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseAssetInServiceV1({ assetId: 'Örnek Kayıt', classId: 'kayit-1', inServiceDate: '2026-01-31', acquisitionCost: '12.5' })).toEqual({ assetId: 'Örnek Kayıt', classId: 'kayit-1', inServiceDate: '2026-01-31', acquisitionCost: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseAssetInServiceV1({ ...{ assetId: 'Örnek Kayıt', classId: 'kayit-1', inServiceDate: '2026-01-31', acquisitionCost: '12.5' }, assetId: undefined })).toThrow()
  })
})
