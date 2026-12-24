/** UBL-TR üretimi, GİB'in resmî şemasıyla doğrulanır. */
import { describe, expect, it } from 'vitest'
import { ratio } from '@atlas/kernel'
import { buildInvoiceXml, contentIssues, partyIssues, percentText, splitName, type UblInvoice, type UblParty, type UblTax } from '../../domain/ubl.ts'
import { validateUblInvoice } from '../../infrastructure/ubl-tr/validator.ts'

const party = (over: Partial<UblParty> = {}): UblParty => ({
  taxId: '1234567801',
  name: 'Acme Ticaret A.Ş.',
  taxOffice: 'Kadıköy',
  street: 'Bağdat Cad. No 1',
  district: 'Kadıköy',
  city: 'İstanbul',
  postalCode: '34710',
  country: { code: 'TR', name: 'Türkiye' },
  phone: '02120000000',
  email: 'bilgi@acme.test',
  website: '',
  mersisNo: '0123456789012345',
  ...over,
})
const vat = (over: Partial<UblTax> = {}): UblTax => ({ type: 'vat', code: '0015', rate: ratio(1, 5), base: '1000.00', amount: '200.00', ...over })
/** Tek satırlı fatura; satır ve belge dökümü aynıdır. */
const invoice = (taxes: UblTax[], over: Partial<UblInvoice> = {}): UblInvoice => ({
  profile: 'TEMELFATURA',
  type: 'SATIS',
  number: 'ABC2026000000001',
  uuid: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
  issueDate: '2026-06-10',
  issueTime: '10:15:00',
  dueDate: '2026-07-10',
  currency: 'TRY',
  rate: '1.000000',
  notes: [],
  supplier: party(),
  customer: party({ taxId: '9876543217', name: 'Bora & Oğulları Ltd. <Şti>', mersisNo: '' }),
  dispatches: [],
  lines: [
    { name: 'Danışmanlık', code: 'HZM-1', qty: '1', uomCode: 'C62', unitPrice: '1000.0000', discountRate: '0', discount: '0.00', net: '1000.00', taxes },
  ],
  taxes,
  totals: { net: '1000.00', discount: '0.00', total: '1200.00', payable: '1200.00' },
  ...over,
})
const flat = (xml: string) => xml.replace(/\s*\n\s*/g, '')

describe('UBL-TR fatura', () => {
  const exempt = vat({ amount: '0.00', exemption: { code: '302', name: 'Hizmet ihracatı' } })
  const withheld = vat({ withholding: { code: '606', name: 'İşgücü temini', percent: 90, amount: '180.00' } })
  const cases: Record<string, UblInvoice> = {
    'temel satış': invoice([vat()], { notes: ['Not & <b>', 'İkinci'], dispatches: [{ no: 'IRS-1', date: '2026-06-09' }] }),
    'iskontolu satır': {
      ...invoice([vat({ base: '900.00', amount: '180.00' })], { totals: { net: '900.00', discount: '100.00', total: '1080.00', payable: '1080.00' } }),
      lines: [
        { name: 'Mal', code: '', qty: '2.5', uomCode: 'KGM', unitPrice: '400.0000', discountRate: '10', discount: '100.00', net: '900.00', taxes: [vat({ base: '900.00', amount: '180.00' })] },
      ],
    },
    tevkifat: invoice([withheld], { type: 'TEVKIFAT', totals: { net: '1000.00', discount: '0.00', total: '1200.00', payable: '1020.00' } }),
    istisna: invoice([exempt], { type: 'ISTISNA', totals: { net: '1000.00', discount: '0.00', total: '1000.00', payable: '1000.00' } }),
    iade: invoice([vat()], { type: 'IADE', returnOf: { number: 'XYZ2026000000005', date: '2026-05-01' } }),
    'dövizli ticari': invoice([vat()], { profile: 'TICARIFATURA', currency: 'USD', rate: '34.123456' }),
    'e-Arşiv gerçek kişi': invoice([vat()], { profile: 'EARSIVFATURA', customer: party({ taxId: '10000000146', name: 'Ayşe Nur Yılmaz', taxOffice: '' }) }),
    'yurt dışı alıcı': invoice([vat()], {
      profile: 'EARSIVFATURA',
      customer: party({ taxId: '2222222222', name: 'Nordwind GmbH', district: '', city: 'Almanya', country: { code: 'DE', name: 'Almanya' } }),
    }),
  }
  for (const [name, data] of Object.entries(cases))
    it(`${name}: GİB şemasına uyar`, async () => {
      expect(contentIssues(data)).toEqual([])
      expect(await validateUblInvoice(buildInvoiceXml(data))).toEqual([])
    })
  it('şemaya uymayan belge yakalanır', async () => {
    const xml = buildInvoiceXml(invoice([vat()])).replace(/<cbc:DocumentCurrencyCode>.*?<\/cbc:DocumentCurrencyCode>/, '')
    expect((await validateUblInvoice(xml))[0]).toContain('DocumentCurrencyCode')
  })

  it('metin kaçışlanır; denetim karakterleri atılır', () => {
    const xml = buildInvoiceXml(invoice([vat()], { notes: ['a\u0001b & <c>'] }))
    expect(xml).toContain('<cbc:Note>ab &amp; &lt;c&gt;</cbc:Note>')
    expect(xml).toContain('Bora &amp; Oğulları Ltd. &lt;Şti&gt;')
  })
  it('tevkifatta vergi toplamı tevkif edilen düşülmüş, ödenecek tutar buna göredir', () => {
    const xml = flat(buildInvoiceXml(cases.tevkifat!))
    expect(xml).toContain('<cac:TaxTotal><cbc:TaxAmount currencyID="TRY">20.00</cbc:TaxAmount>')
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="TRY">1200.00</cbc:TaxInclusiveAmount>')
    expect(xml).toContain('<cbc:PayableAmount currencyID="TRY">1020.00</cbc:PayableAmount>')
  })
  it('iskonto satırda oranıyla, belgede brüt tutarla görünür', () => {
    const xml = flat(buildInvoiceXml(cases['iskontolu satır']!))
    expect(xml).toContain('<cbc:MultiplierFactorNumeric>0.1</cbc:MultiplierFactorNumeric>')
    expect(xml).toContain('<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="TRY">1000.00</cbc:LineExtensionAmount>')
  })
})

describe('gönderim öncesi denetim', () => {
  it('taraf bilgileri', () => {
    expect(partyIssues('Alıcı', party())).toEqual([])
    expect(partyIssues('Alıcı', party({ taxId: '', street: '', city: '', district: '' }))).toHaveLength(4)
    expect(partyIssues('Alıcı', party({ taxId: '10000000146', name: 'Ayşe' }))).toEqual(['Alıcı: gerçek kişide ad ve soyad gerekli.'])
  })
  it('istisna kodu olmayan %0 KDV, KDV’siz satır ve numarasız iade geçmez', () => {
    expect(contentIssues(invoice([vat({ rate: ratio(0), amount: '0.00' })]))[0]).toContain('istisna kodu')
    expect(contentIssues(invoice([]))[0]).toContain('KDV seçilmemiş')
    expect(contentIssues(invoice([vat()], { type: 'IADE', returnOf: { number: 'A-1', date: '2026-05-01' } }))[0]).toContain('16 haneli')
  })
  it('oran ve ad biçimleri', () => {
    expect([ratio(1, 5), ratio(1, 100), ratio(0), ratio(189, 20000), ratio(1)].map(percentText)).toEqual(['20', '1', '0', '0.945', '100'])
    expect(splitName('Ayşe Nur  Yılmaz')).toEqual({ first: 'Ayşe Nur', family: 'Yılmaz' })
  })
})
