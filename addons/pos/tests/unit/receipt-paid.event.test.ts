/** pos.receipt-paid.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseReceiptPaidV1 } from '../../contracts/events/receipt-paid.v1.ts'

describe('pos.receipt-paid.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseReceiptPaidV1({ receiptId: 'Örnek Fiş', number: 'Örnek No', kind: 'Örnek Tür', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', shiftId: 'Örnek Vardiya', partnerId: 'Örnek Müşteri', soldOn: '2026-01-31', total: '12.5' })).toEqual({ receiptId: 'Örnek Fiş', number: 'Örnek No', kind: 'Örnek Tür', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', shiftId: 'Örnek Vardiya', partnerId: 'Örnek Müşteri', soldOn: '2026-01-31', total: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseReceiptPaidV1({ ...{ receiptId: 'Örnek Fiş', number: 'Örnek No', kind: 'Örnek Tür', storeId: 'Örnek Mağaza', registerId: 'Örnek Kasa', shiftId: 'Örnek Vardiya', partnerId: 'Örnek Müşteri', soldOn: '2026-01-31', total: '12.5' }, receiptId: undefined })).toThrow()
  })
})
