import { describe, expect, it } from 'vitest'
import { Money, installPreferences } from '@atlas/kernel'
import { agreementApplies, marginOf, pickAgreements, type AgreementLine, type AgreementRule } from '../../domain/commercial.ts'
import { documentNo, printed, trMoney, trPrice } from '../../application/format.ts'

const rule = (over: Partial<AgreementRule> = {}): AgreementRule => ({
  code: 'A',
  customerScope: 'all',
  partnerGroupId: null,
  customerId: null,
  productScope: 'all',
  categoryId: null,
  variantId: null,
  percent: '10',
  minQty: null,
  minAmount: null,
  validFrom: null,
  validTo: null,
  stackable: false,
  ...over,
})
const line: AgreementLine = {
  customerId: 'c1',
  partnerGroupId: 'g1',
  variantId: 'v1',
  categoryIds: ['alt', 'ust'],
  qty: '10',
  grossLocal: Money.parse('1000', 'TRY'),
  date: '2026-06-15',
}

describe('iskonto anlaşması seçimi', () => {
  it.each<[string, Partial<AgreementRule>, boolean]>([
    ['müşteri grubu', { customerScope: 'group', partnerGroupId: 'g1' }, true],
    ['başka müşteri', { customerScope: 'customer', customerId: 'c2' }, false],
    ['üst kategori', { productScope: 'category', categoryId: 'ust' }, true],
    ['başka ürün', { productScope: 'product', variantId: 'v2' }, false],
    ['en az miktar sınırda', { minQty: '10' }, true],
    ['en az miktarın altında', { minQty: '10.0001' }, false],
    ['en az tutar sınırda', { minAmount: '1000' }, true],
    ['en az tutarın altında', { minAmount: '1000.01' }, false],
    ['son günü', { validTo: '2026-06-15' }, true],
    ['süresi geçmiş', { validTo: '2026-06-14' }, false],
    ['başlamamış', { validFrom: '2026-06-16' }, false],
  ])('%s', (_, over, expected) => {
    expect(agreementApplies(rule(over), line)).toBe(expected)
  })

  it('kur bilinmiyorsa tutar şartlı anlaşma uygulanmaz', () => {
    expect(agreementApplies(rule({ minAmount: '1' }), { ...line, grossLocal: undefined })).toBe(false)
  })

  it('müşteriye en çok indirim veren seçilir: tek anlaşma ya da birleşebilenlerin zinciri', () => {
    const stack = [rule({ code: 'B', percent: '8', stackable: true }), rule({ code: 'C', percent: '5', stackable: true })]
    expect(pickAgreements([], 3)).toBeUndefined()
    expect(pickAgreements([rule(), rule({ code: 'Z', percent: '7' })], 3)).toEqual({ codes: ['A'], discounts: ['10'] })
    expect(pickAgreements([rule(), ...stack], 3)).toEqual({ codes: ['B', 'C'], discounts: ['8', '5'] })
    expect(pickAgreements([rule({ percent: '20' }), ...stack], 3)?.codes).toEqual(['A'])
  })

  it('iskonto basamağı yetmezse kalanlar tek zincirde birleşir', () => {
    const three = ['10', '10', '10'].map((percent, i) => rule({ code: `S${i}`, percent, stackable: true }))
    expect(pickAgreements(three, 1)?.discounts).toEqual(['27.1'])
    expect(pickAgreements(three, 2)?.discounts).toEqual(['10', '19'])
  })
})

describe('kâr marjı', () => {
  const try_ = (v: string) => Money.parse(v, 'TRY')
  it('satışa oranlanır; zarar eksi, sıfır satış orandan yoksundur', () => {
    expect(marginOf(try_('200'), try_('150')).percent).toBe('25')
    expect(marginOf(try_('100'), try_('150'))).toMatchObject({ percent: '-50' })
    expect(marginOf(try_('0'), try_('10')).percent).toBe('')
  })
})

describe('belge biçimleri', () => {
  it('Türkçe tutar, birim fiyat ve sürümlü numara', () => {
    expect([trMoney('1234.5'), trPrice('12.5000'), trPrice('0.1234')]).toEqual(['1.234,50', '12,50', '0,1234'])
    expect([documentNo({ number: 'TK-1', revision: 1 }), documentNo({ number: 'TK-1', revision: 3 })]).toEqual(['TK-1', 'TK-1 / R3'])
  })
})

describe('müşteriye giden belge', () => {
  it('gönderenin sayı ve tarih biçiminden etkilenmez', () => {
    installPreferences(() => ({ numberFormat: 'point', dateFormat: 'mdy/' }))
    try {
      expect([trMoney('1234.5'), printed.money('1234.5'), printed.price('12.3456'), printed.qty('2.5'), printed.day('2026-12-31')]).toEqual(['1,234.50', '1.234,50', '12,3456', '2,5', '31.12.2026'])
    } finally {
      installPreferences(undefined)
    }
  })
})
