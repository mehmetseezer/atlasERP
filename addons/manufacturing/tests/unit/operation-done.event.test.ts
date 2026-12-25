/** manufacturing.operation-done.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseOperationDoneV1 } from '../../contracts/events/operation-done.v1.ts'

describe('manufacturing.operation-done.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseOperationDoneV1({ workOrderId: 'Örnek Work order id', number: 'Örnek Number', operationId: 'Örnek Operation id', sequence: 3, workcenterId: 'Örnek Workcenter id', variantId: 'Örnek Variant id', qtyDone: '12.5', qtyScrap: '12.5', qualityCheck: true })).toEqual({ workOrderId: 'Örnek Work order id', number: 'Örnek Number', operationId: 'Örnek Operation id', sequence: 3, workcenterId: 'Örnek Workcenter id', variantId: 'Örnek Variant id', qtyDone: '12.5', qtyScrap: '12.5', qualityCheck: true })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseOperationDoneV1({ ...{ workOrderId: 'Örnek Work order id', number: 'Örnek Number', operationId: 'Örnek Operation id', sequence: 3, workcenterId: 'Örnek Workcenter id', variantId: 'Örnek Variant id', qtyDone: '12.5', qtyScrap: '12.5', qualityCheck: true }, workOrderId: undefined })).toThrow()
  })
})
