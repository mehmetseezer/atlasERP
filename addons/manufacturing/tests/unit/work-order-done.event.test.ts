/** manufacturing.work-order-done.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseWorkOrderDoneV1 } from '../../contracts/events/work-order-done.v1.ts'

describe('manufacturing.work-order-done.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseWorkOrderDoneV1({ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', variantId: 'kayit-1', qtyPlanned: '12.5', qtyProduced: '12.5', qtyScrapped: '12.5', warehouseId: 'kayit-1' })).toEqual({ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', variantId: 'kayit-1', qtyPlanned: '12.5', qtyProduced: '12.5', qtyScrapped: '12.5', warehouseId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseWorkOrderDoneV1({ ...{ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', variantId: 'kayit-1', qtyPlanned: '12.5', qtyProduced: '12.5', qtyScrapped: '12.5', warehouseId: 'kayit-1' }, workOrderId: undefined })).toThrow()
  })
})
