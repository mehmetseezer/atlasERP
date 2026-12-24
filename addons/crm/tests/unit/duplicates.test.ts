/** Mükerrer taramasının eşleşme kuralları (Modül Kitapçığı crm, iş kuralı 1). */
import { describe, expect, it } from 'vitest'
import { companyKey, duplicateReasons } from '../../domain/duplicates.ts'

const EMPTY = { email: '', phone: '', name: '' }

describe('crm · mükerrer eşleşme', () => {
  it('yazım farkı eşleşmeyi bozmaz', () => {
    const a = { email: 'Bilgi@Delta.test ', phone: '+90 (532) 111 22 33', name: 'Delta Gıda San. ve Tic. A.Ş.' }
    expect(duplicateReasons(a, { email: 'bilgi@delta.test', phone: '05321112233', name: 'DELTA GIDA' })).toEqual(['e-posta', 'telefon', 'şirket adı'])
  })
  it('boş bilgi eşleşmez; şirket türünden ibaret ad kendisi olarak kalır', () => {
    expect(duplicateReasons(EMPTY, EMPTY)).toEqual([])
    expect(duplicateReasons({ ...EMPTY, phone: '123' }, { ...EMPTY, phone: '123' })).toEqual([])
    expect(companyKey('Ticaret Ltd. Şti.')).not.toBe('')
    expect(duplicateReasons({ ...EMPTY, name: 'Delta Gıda' }, { ...EMPTY, name: 'Delta Lojistik' })).toEqual([])
  })
})
