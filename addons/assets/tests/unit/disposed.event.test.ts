/** assets.disposed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseDisposedV1 } from '../../contracts/events/disposed.v1.ts'

describe('assets.disposed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseDisposedV1({ disposalId: 'Örnek İşlem', assetId: 'Örnek Kart', classId: 'Örnek Sınıf', kind: 'Örnek Tür', date: 'Örnek Tarih', cost: 'Örnek Bedel', accumulated: 'Örnek Birikmiş', saleAmount: 'Örnek Satış bedeli', costCenter: 'Örnek Masraf merkezi' })).toEqual({ disposalId: 'Örnek İşlem', assetId: 'Örnek Kart', classId: 'Örnek Sınıf', kind: 'Örnek Tür', date: 'Örnek Tarih', cost: 'Örnek Bedel', accumulated: 'Örnek Birikmiş', saleAmount: 'Örnek Satış bedeli', costCenter: 'Örnek Masraf merkezi' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseDisposedV1({ ...{ disposalId: 'Örnek İşlem', assetId: 'Örnek Kart', classId: 'Örnek Sınıf', kind: 'Örnek Tür', date: 'Örnek Tarih', cost: 'Örnek Bedel', accumulated: 'Örnek Birikmiş', saleAmount: 'Örnek Satış bedeli', costCenter: 'Örnek Masraf merkezi' }, disposalId: undefined })).toThrow()
  })
})
