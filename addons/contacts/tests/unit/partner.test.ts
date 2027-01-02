import { describe, expect, it } from 'vitest'
import { ibanIssue, missingInfo, taxIdentityIssues, type TaxIdentityInput } from '../../domain/partner.ts'

const base: TaxIdentityInput = {
  kind: 'company',
  countryCode: 'TR',
  taxNumber: '1234567808',
  nationalId: '',
  taxOfficeId: 'vd1',
  foreignTaxId: '',
}
const paths = (input: Partial<TaxIdentityInput>) => taxIdentityIssues({ ...base, ...input }).map((i) => i.path)

describe('taxIdentityIssues (kural 2)', () => {
  it('Türkiye tüzel kişide VKN ve vergi dairesi zorunlu', () => {
    expect(paths({})).toEqual([])
    expect(paths({ taxNumber: '' })).toEqual(['taxNumber'])
    expect(paths({ taxOfficeId: '' })).toEqual(['taxOfficeId'])
    expect(paths({ taxNumber: '1234567801' })).toEqual(['taxNumber'])
  })
  it('gerçek kişide TCKN zorunlu; VKN girilirse vergi dairesi istenir', () => {
    expect(paths({ kind: 'person', taxNumber: '', taxOfficeId: '', nationalId: '10000000146' })).toEqual([])
    expect(paths({ kind: 'person', taxNumber: '', taxOfficeId: '' })).toEqual(['nationalId'])
    expect(paths({ kind: 'person', nationalId: '10000000146', taxOfficeId: '' })).toEqual(['taxOfficeId'])
    expect(paths({ kind: 'person', taxNumber: '', nationalId: '12345678901' })).toContain('nationalId')
  })
  it('potansiyel müşteride vergi kimliği sonradan girilir; girilen numara yine doğrulanır', () => {
    expect(paths({ prospectOnly: true, taxNumber: '', taxOfficeId: '' })).toEqual([])
    expect(paths({ prospectOnly: true, taxNumber: '1234567801' })).toEqual(['taxNumber'])
  })
  it('yurt dışı caride VKN aranmaz ama girilen VKN yine doğrulanır', () => {
    expect(paths({ countryCode: 'DE', taxNumber: '', taxOfficeId: '' })).toEqual([])
    expect(paths({ countryCode: 'DE', taxNumber: '1234567801' })).toEqual(['taxNumber'])
  })
})

describe('ibanIssue (kural 4)', () => {
  it('TR IBAN 26 karakter ve mod-97', () => {
    expect(ibanIssue('TR33 0006 1005 1978 6457 8413 26')).toBeUndefined()
    expect(ibanIssue('TR33 0006 1005 1978 6457 8413 27')).toMatch(/kontrol hanesi/)
    expect(ibanIssue('TR3300061005197864578413')).toMatch(/26 karakter/)
  })
  it('diğer ülkeler uzunluk tablosuyla', () => {
    expect(ibanIssue('DE89370400440532013000')).toBeUndefined()
    expect(ibanIssue('GB82WEST12345698765432')).toBeUndefined()
    expect(ibanIssue('DE8937040044053201300')).toMatch(/geçerli bir IBAN değil/)
    expect(ibanIssue('1234')).toMatch(/ülke kodu/)
  })
})

describe('missingInfo', () => {
  it('fatura adresi olmayan müşteri ve tedarikçide uyarır', () => {
    expect(missingInfo({ hasInvoiceAddress: false, email: 'a@b.c', phone: '', roles: ['customer'] })).toHaveLength(1)
    expect(missingInfo({ hasInvoiceAddress: false, email: 'a@b.c', phone: '', roles: ['prospect'] })).toHaveLength(0)
    expect(missingInfo({ hasInvoiceAddress: true, email: '', phone: '', roles: ['supplier'] })).toEqual([
      'Telefon veya e-posta girilmemiş.',
    ])
  })
})
