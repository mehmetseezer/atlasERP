/** pos.shift-closed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseShiftClosedV1 } from '../../contracts/events/shift-closed.v1.ts'

describe('pos.shift-closed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseShiftClosedV1({ shiftId: 'Örnek Vardiya', number: 'Örnek No', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', cashierId: 'Örnek Kasiyer', closedOn: '2026-01-31', salesTotal: '12.5', returnTotal: '12.5', cashTotal: '12.5', cardTotal: '12.5', difference: '12.5' })).toEqual({ shiftId: 'Örnek Vardiya', number: 'Örnek No', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', cashierId: 'Örnek Kasiyer', closedOn: '2026-01-31', salesTotal: '12.5', returnTotal: '12.5', cashTotal: '12.5', cardTotal: '12.5', difference: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseShiftClosedV1({ ...{ shiftId: 'Örnek Vardiya', number: 'Örnek No', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', cashierId: 'Örnek Kasiyer', closedOn: '2026-01-31', salesTotal: '12.5', returnTotal: '12.5', cashTotal: '12.5', cardTotal: '12.5', difference: '12.5' }, shiftId: undefined })).toThrow()
  })
})
