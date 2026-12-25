/** quality.supplier-score-updated.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseSupplierScoreUpdatedV1 } from '../../contracts/events/supplier-score-updated.v1.ts'

describe('quality.supplier-score-updated.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseSupplierScoreUpdatedV1({ supplierId: 'Örnek Supplier id', period: 'Örnek Period', qtyInspected: 'Örnek Qty inspected', qtyRejected: 'Örnek Qty rejected' })).toEqual({ supplierId: 'Örnek Supplier id', period: 'Örnek Period', qtyInspected: 'Örnek Qty inspected', qtyRejected: 'Örnek Qty rejected' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseSupplierScoreUpdatedV1({ ...{ supplierId: 'Örnek Supplier id', period: 'Örnek Period', qtyInspected: 'Örnek Qty inspected', qtyRejected: 'Örnek Qty rejected' }, supplierId: undefined })).toThrow()
  })
})
