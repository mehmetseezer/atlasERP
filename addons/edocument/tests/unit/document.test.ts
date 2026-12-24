import { describe, expect, it } from 'vitest'
import {
  cancelBlocker,
  canRetryCancel,
  chooseKind,
  chooseProfile,
  documentNumber,
  DOCUMENT_NO,
  invoiceTypeOf,
  retryDelayMs,
  type TypeInput,
} from '../../domain/document.ts'

const tax = (over: Partial<TypeInput['taxes'][number]> = {}) => ({ type: 'vat', withholdingCode: '', exemptionCode: '', ...over })
const typeOf = (isReturn: boolean, ...taxes: Array<ReturnType<typeof tax>>) => invoiceTypeOf({ isReturn, taxes })

describe('belge türü ve senaryo (iş kuralları 1, 2)', () => {
  it('alıcı ve şirket e-Fatura kullanıcısıysa e-Fatura, değilse e-Arşiv, o da kapalıysa kâğıt', () => {
    expect(chooseKind({ efatura: true, earsiv: true }, true)).toBe('efatura')
    expect(chooseKind({ efatura: true, earsiv: true }, false)).toBe('earsiv')
    expect(chooseKind({ efatura: false, earsiv: true }, true)).toBe('earsiv')
    expect(chooseKind({ efatura: true, earsiv: false }, false)).toBeUndefined()
  })
  it('alıcının senaryosu şirket varsayılanından önce gelir; iade her zaman temeldir', () => {
    expect(chooseProfile('efatura', 'SATIS', '', 'TICARIFATURA')).toBe('TICARIFATURA')
    expect(chooseProfile('efatura', 'SATIS', 'TEMELFATURA', 'TICARIFATURA')).toBe('TEMELFATURA')
    expect(chooseProfile('efatura', 'IADE', 'TICARIFATURA', 'TICARIFATURA')).toBe('TEMELFATURA')
    expect(chooseProfile('earsiv', 'SATIS', 'TICARIFATURA', 'TICARIFATURA')).toBe('EARSIVFATURA')
  })
})

describe('fatura tipi (iş kuralı 3)', () => {
  it('vergi dökümünden türetilir', () => {
    expect(typeOf(false, tax())).toEqual({ type: 'SATIS' })
    expect(typeOf(false, tax(), tax({ withholdingCode: '606' }))).toEqual({ type: 'TEVKIFAT' })
    expect(typeOf(false, tax({ exemptionCode: '302' }))).toEqual({ type: 'ISTISNA' })
    expect(typeOf(false, tax({ exemptionCode: '351' }))).toEqual({ type: 'SATIS' })
    expect(typeOf(false, tax({ exemptionCode: '701' }))).toEqual({ type: 'IHRACKAYITLI' })
    expect(typeOf(false, tax({ exemptionCode: '805' }))).toEqual({ type: 'OZELMATRAH' })
    expect(typeOf(true, tax({ withholdingCode: '606' }))).toEqual({ type: 'IADE' })
  })
  it('tek belgeye sığmayan karışım faturada düzeltilir', () => {
    expect(typeOf(false, tax({ withholdingCode: '606' }), tax({ exemptionCode: '302' }))).toHaveProperty('issue')
    expect(typeOf(false, tax({ exemptionCode: '701' }), tax({ exemptionCode: '302' }))).toHaveProperty('issue')
  })
  it('ek bilgi isteyen belgeler kapsam dışıdır', () => {
    for (const exemptionCode of ['301', '308', '339', '555', '702'])
      expect(typeOf(false, tax({ exemptionCode })), exemptionCode).toHaveProperty('unsupported')
    expect(typeOf(false, tax(), tax({ type: 'income_withholding' }))).toHaveProperty('unsupported')
    expect(typeOf(true)).toHaveProperty('unsupported')
  })
})

describe('numara, deneme ve iptal', () => {
  it('numara önek, yıl ve 9 haneli sıradır', () => {
    expect(documentNumber('ABC', 2026, 1)).toBe('ABC2026000000001')
    expect(DOCUMENT_NO.test(documentNumber('A1B', 2027, 999_999_999))).toBe(true)
  })
  it('bekleme üstel artar, 4 saati aşmaz', () => {
    expect([1, 2, 3].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000])
    expect(retryDelayMs(30)).toBe(4 * 3_600_000)
  })
  it('e-Arşiv iptal süresi düzenleme tarihinden sayılır', () => {
    const doc = { kind: 'earsiv', status: 'delivered', documentNo: 'ARS2026000000001', issueDate: '2026-06-01' } as const
    expect(cancelBlocker(doc, '2026-06-09', 8)).toBeUndefined()
    expect(cancelBlocker(doc, '2026-06-10', 8)).toContain('iade faturası')
    expect(cancelBlocker({ ...doc, kind: 'efatura' }, '2026-06-01', 8)).toContain('GİB portalından')
    expect(cancelBlocker({ ...doc, kind: 'efatura', status: 'error' }, '2026-07-01', 8)).toBeUndefined()
    expect(cancelBlocker({ ...doc, status: 'sending' }, '2026-06-01', 8)).toContain('gönderiliyor')
  })
  it('yalnızca iletilememiş e-Arşiv iptali yeniden denenir', () => {
    expect(canRetryCancel('earsiv', 'cancel_requested', 1)).toBe(true)
    expect(canRetryCancel('earsiv', 'cancel_requested', 0)).toBe(false)
    expect(canRetryCancel('efatura', 'cancel_requested', 1)).toBe(false)
  })
})
