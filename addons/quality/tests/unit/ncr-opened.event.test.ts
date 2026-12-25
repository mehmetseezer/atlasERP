/** quality.ncr-opened.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseNcrOpenedV1 } from '../../contracts/events/ncr-opened.v1.ts'

describe('quality.ncr-opened.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseNcrOpenedV1({ ncrId: 'Örnek Kayıt', number: 'Örnek Uygunsuzluk no', sourceType: 'supplier', sourceRef: 'Örnek Kaynak belge', variantId: 'kayit-1', qty: '12.5', supplierId: 'kayit-1', severity: 'minor' })).toEqual({ ncrId: 'Örnek Kayıt', number: 'Örnek Uygunsuzluk no', sourceType: 'supplier', sourceRef: 'Örnek Kaynak belge', variantId: 'kayit-1', qty: '12.5', supplierId: 'kayit-1', severity: 'minor' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseNcrOpenedV1({ ...{ ncrId: 'Örnek Kayıt', number: 'Örnek Uygunsuzluk no', sourceType: 'supplier', sourceRef: 'Örnek Kaynak belge', variantId: 'kayit-1', qty: '12.5', supplierId: 'kayit-1', severity: 'minor' }, ncrId: undefined })).toThrow()
  })
})
