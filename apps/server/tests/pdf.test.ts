/** PDF üretici (ADR-0041): Türkçe belge, bölüm satırları, çok sayfa ve karekod. */
import { describe, expect, it } from 'vitest'
import type { PrintDocument } from '@atlas/sdk'
import { PdfmakeRenderer, pdfDefinition } from '../start/pdf.ts'

const document = (rows: number): PrintDocument => ({
  title: 'Satış teklifi',
  number: 'TK-2026-00012 / R2',
  issuer: { name: 'Acme Ticaret A.Ş.', lines: ['Şişli, İstanbul', '', 'Vergi dairesi / no: Mecidiyeköy 1234567808'] },
  parties: [{ title: 'Müşteri', name: 'Öğüt Gıda Ltd. Şti.', lines: ['Çankaya, Ankara'] }],
  facts: [
    { label: 'Tarih', value: '26.12.2026' },
    { label: 'Geçerlilik', value: '25.01.2027' },
  ],
  table: {
    columns: [{ label: 'Kod' }, { label: 'Açıklama', fill: true }, { label: 'Miktar', align: 'right' }, { label: 'Birim fiyat', align: 'right' }, { label: 'Tutar', align: 'right' }],
    rows: [
      { kind: 'section', cells: ['İçecekler'] },
      ...Array.from({ length: rows }, (_, i) => ({ cells: [`SU-${i + 1}`, 'Doğal kaynak suyu 0,5 L (24’lü koli)', '12', '1.250,00', '15.000,00'] })),
      { kind: 'note', cells: ['Fiyatlara nakliye dahildir.'] },
    ],
  },
  totals: [
    { label: 'Matrah', value: '15.000,00' },
    { label: 'Genel toplam (₺)', value: '18.000,00', strong: true },
  ],
  notes: [{ title: 'Not', text: 'Ödeme 30 gün vadelidir.' }],
  qr: 'https://ornek.test/TK-2026-00012',
  footer: 'Bu belge Atlas ERP ile düzenlenmiştir.',
})

describe('PdfmakeRenderer', () => {
  it('A4 PDF üretir; uzun tablo sayfalara bölünür', async () => {
    const renderer = new PdfmakeRenderer()
    const [short, long] = [await renderer.render(document(2)), await renderer.render(document(80))]
    const pages = (pdf: Uint8Array) => (Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
    expect(Buffer.from(short.subarray(0, 5)).toString()).toBe('%PDF-')
    expect(pages(short)).toBe(1)
    expect(pages(long)).toBeGreaterThan(1)
  })

  it('belge metni pdfmake tanımına yalnızca metin olarak girer', () => {
    const hostile = { ...document(0), notes: [{ title: 'Not', text: '{"image":"/etc/passwd"}' }] }
    expect(JSON.stringify(pdfDefinition(hostile).content)).not.toContain('"image":')
  })
})
