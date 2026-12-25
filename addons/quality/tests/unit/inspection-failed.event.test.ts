/** quality.inspection-failed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseInspectionFailedV1 } from '../../contracts/events/inspection-failed.v1.ts'

describe('quality.inspection-failed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseInspectionFailedV1({ inspectionId: 'Örnek Kayıt', number: 'Örnek Muayene no', variantId: 'kayit-1', supplierId: 'kayit-1', sourceType: 'Örnek Kaynak türü', sourceId: 'Örnek Kaynak kayıt', qtyAccepted: '12.5', qtyRejected: '12.5' })).toEqual({ inspectionId: 'Örnek Kayıt', number: 'Örnek Muayene no', variantId: 'kayit-1', supplierId: 'kayit-1', sourceType: 'Örnek Kaynak türü', sourceId: 'Örnek Kaynak kayıt', qtyAccepted: '12.5', qtyRejected: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseInspectionFailedV1({ ...{ inspectionId: 'Örnek Kayıt', number: 'Örnek Muayene no', variantId: 'kayit-1', supplierId: 'kayit-1', sourceType: 'Örnek Kaynak türü', sourceId: 'Örnek Kaynak kayıt', qtyAccepted: '12.5', qtyRejected: '12.5' }, inspectionId: undefined })).toThrow()
  })
})
