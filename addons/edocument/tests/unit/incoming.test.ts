/** Gelen belgenin okunması, alış satırına çevrilmesi ve e-İrsaliye üretimi. */
import { describe, expect, it } from 'vitest'
import { itemKey, priceLine, samePercent } from '../../domain/bill-lines.ts'
import { buildDespatchXml, despatchIssues, type UblDespatch } from '../../domain/despatch.ts'
import { readUbl } from '../../domain/ubl-reader.ts'
import type { UblParty } from '../../domain/ubl-party.ts'
import { XmlReadError, readXml, textAt } from '../../domain/xml-reader.ts'
import { sampleInbox } from '../../infrastructure/providers/test-inbox.ts'
import { validateUbl } from '../../infrastructure/ubl-tr/validator.ts'
import { contentView, printContent } from '../../application/content-view.ts'

const party = (over: Partial<UblParty> = {}): UblParty => ({
  taxId: '1234567808',
  name: 'Acme Ticaret A.Ş.',
  taxOffice: 'Kadıköy',
  street: 'Bağdat Cad. No 1',
  district: 'Kadıköy',
  city: 'İstanbul',
  postalCode: '34710',
  country: { code: 'TR', name: 'Türkiye' },
  phone: '',
  email: '',
  website: '',
  mersisNo: '',
  ...over,
})
const despatch = (over: Partial<UblDespatch> = {}): UblDespatch => ({
  number: 'IRS2026000000001',
  uuid: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
  issueDate: '2026-06-10',
  issueTime: '10:15:00',
  despatchDate: '2026-06-10',
  despatchTime: '10:15:00',
  notes: ['Sevk no: SV-1'],
  supplier: party(),
  customer: party({ taxId: '10000000146', name: 'Ayşe Nur Yılmaz', taxOffice: '' }),
  deliveryAddress: 'Şantiye, Gebze',
  plate: '34ABC123',
  trailer: '',
  driver: { name: 'Can Demir', nationalId: '10000000146' },
  carrier: { name: '', taxId: '' },
  lines: [{ name: 'Vida', code: 'V-1', qty: '5.000', uomCode: 'C62' }],
  ...over,
})

describe('XML okuyucu', () => {
  it('ad alanı önekini, varlıkları ve CDATA’yı çözer', () => {
    const root = readXml('<?xml version="1.0"?><!-- not --><a:R xmlns:a="u"><b:T>A &amp; B &#x130;<![CDATA[<c>]]></b:T></a:R>')
    expect(textAt(root, 'T')).toBe('A & B İ<c>')
  })
  it.each(['', '<a>', '<a></b>', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', '<a>&x;</a>'])('güvensiz ya da bozuk belgeyi reddeder: %s', (xml) => {
    expect(() => readXml(xml)).toThrow(XmlReadError)
  })
})

describe('gelen belge', () => {
  it('örnek belgeler okunur ve GİB şemasına uyar', async () => {
    const [basic, commercial, waybill] = sampleInbox()
    for (const d of [basic!, commercial!, waybill!]) expect(await validateUbl(d.xml)).toEqual([])
    expect(readUbl(basic!.xml)).toMatchObject({ kind: 'invoice', profile: 'TEMELFATURA', totals: { payable: '720.00' }, supplier: { taxId: '1234567808' }, lines: [{ sellerCode: 'ORN-VIDA-M6' }, {}] })
    expect(readUbl(waybill!.xml)).toMatchObject({ kind: 'despatch', shipment: { plate: '34TST034' } })
  })
  it('çıktı biçimlenmiş metin ve GİB karekodu taşır', () => {
    const d = readUbl(sampleInbox()[0]!.xml)
    expect(contentView(d).totals.at(-1)).toMatchObject({ value: '720,00 TRY' })
    const print = printContent(d)
    expect(JSON.parse(print.qr!)).toMatchObject({ vkntckn: '1234567808', no: 'ORN2026000000001', vergidahil: '720.00', odenecek: '720.00' })
    expect(print.table.rows[0]!.cells).toHaveLength(print.table.columns.length)
    const waybill = printContent(readUbl(sampleInbox()[2]!.xml))
    expect(waybill.table.rows[0]!.cells).toHaveLength(waybill.table.columns.length)
    expect(JSON.parse(waybill.qr!)).toMatchObject({ plaka: '34TST034' })
  })
})

describe('alış satırı', () => {
  it.each([
    [{ qty: '200', unitPrice: '2.5', net: '450.00' }, { qty: '200.000', unitPrice: '2.5000', discount: '10.00' }],
    [{ qty: '3', unitPrice: '10', net: '30' }, { qty: '3.000', unitPrice: '10.0000', discount: '' }],
    // Fiyat belgede yanlışsa ya da yoksa net tutar esas alınır.
    [{ qty: '4', unitPrice: '0', net: '100' }, { qty: '4.000', unitPrice: '25.0000', discount: '' }],
  ])('%o', (line, expected) => expect(priceLine(line)).toEqual(expected))
  it('oran ve ürün anahtarı yazıma bağlı değildir', () => {
    expect(samePercent('20.0', { numerator: 1, denominator: 5 })).toBe(true)
    expect(samePercent('10', { numerator: 1, denominator: 5 })).toBe(false)
    expect(itemKey({ sellerCode: '', name: ' ÇELİK  Vida ' })).toBe(itemKey({ sellerCode: '', name: 'çelik vida' }))
  })
})

describe('e-İrsaliye', () => {
  const carrier = { name: 'Hızlı Kargo A.Ş.', taxId: '4000001376' }
  it.each([
    ['kendi aracı', despatch()],
    ['dorseli', despatch({ trailer: '34DRS01' })],
    ['yalnız taşıyıcı', despatch({ plate: '', driver: { name: '', nationalId: '' }, carrier })],
  ])('%s: GİB şemasına uyar ve geri okunur', async (_name, d) => {
    expect(despatchIssues(d)).toEqual([])
    const xml = buildDespatchXml(d)
    expect(await validateUbl(xml)).toEqual([])
    expect(readUbl(xml)).toMatchObject({ number: d.number, customer: { name: 'Ayşe Nur Yılmaz' }, shipment: { plate: d.plate }, lines: [{ name: 'Vida', uomCode: 'C62' }] })
  })
  it('araç da taşıyıcı da yoksa gönderilemez', () => {
    expect(despatchIssues(despatch({ plate: '', driver: { name: '', nationalId: '' } })).join()).toMatch(/plaka/i)
  })
})
