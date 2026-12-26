/** Okunmuş belgenin ekran modeli; kayıt sayfası ve önizleme aynı şablonu kullanır. Metinler burada biçimlenir. */
import type { DocumentContentDto, DocumentPartyDto, DocumentReferenceDto, DocumentTaxDto } from '../../contracts/index.ts'
import { dmy, trMoney } from './form-errors.ts'
import { INVOICE_TYPE, PROFILE } from './labels.ts'

export interface ContentView {
  readonly title: string
  readonly number: string
  readonly facts: ReadonlyArray<{ label: string; value: string }>
  readonly parties: ReadonlyArray<{ title: string; name: string; lines: readonly string[] }>
  /** Fiyatsız irsaliyede fiyat ve tutar sütunları yazılmaz */
  readonly priced: boolean
  readonly lines: ReadonlyArray<{ no: string; code: string; name: string; note: string; qty: string; price: string; discount: string; taxes: string; net: string }>
  readonly totals: ReadonlyArray<{ label: string; value: string; strong?: boolean }>
  readonly notes: readonly string[]
}

const trNumber = (value: string): string => {
  const [i = '0', f = ''] = value.replace('-', '').split('.')
  const fraction = f.replace(/0+$/, '')
  return `${value.startsWith('-') ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${fraction ? `,${fraction}` : ''}`
}
const party = (title: string, p: DocumentPartyDto) => ({
  title,
  name: p.name,
  lines: [
    p.street,
    [p.postalCode, p.district, p.city].filter(Boolean).join(' '),
    [p.taxOffice && `${p.taxOffice} VD`, p.taxId && `${p.taxId.length === 11 ? 'TCKN' : 'VKN'} ${p.taxId}`].filter(Boolean).join(' · '),
    [p.phone, p.email].filter(Boolean).join(' · '),
  ].filter(Boolean),
})
const refs = (label: string, list: readonly DocumentReferenceDto[]) =>
  list.length ? [{ label, value: list.map((r) => (r.date ? `${r.no} (${dmy(r.date)})` : r.no)).join(', ') }] : []
const taxText = (t: DocumentTaxDto) => `${t.name || t.code} %${trNumber(t.percent)}`

const UNITS: Readonly<Record<string, string>> = { C62: 'adet', NIU: 'adet', KGM: 'kg', GRM: 'g', MTR: 'm', MTK: 'm²', MTQ: 'm³', LTR: 'lt', HUR: 'saat', DAY: 'gün', TNE: 'ton', SET: 'takım', PA: 'paket', BX: 'kutu', KWH: 'kWh' }

export function contentView(d: DocumentContentDto): ContentView {
  const money = (v: string) => trMoney(v)
  const fact = (label: string, value: string) => (value ? [{ label, value }] : [])
  const invoice = d.kind === 'invoice'
  const priced = invoice || d.lines.some((l) => /[1-9]/.test(l.unitPrice))
  const s = d.shipment
  return {
    title: invoice ? (d.profile === 'EARSIVFATURA' ? 'e-Arşiv fatura' : 'e-Fatura') : 'e-İrsaliye',
    number: d.number,
    facts: [
      { label: 'Belge no', value: d.number },
      { label: 'ETTN', value: d.uuid },
      { label: 'Tarih', value: [dmy(d.issueDate), d.issueTime.slice(0, 5)].filter(Boolean).join(' ') },
      { label: 'Senaryo', value: PROFILE[d.profile] ?? d.profile },
      { label: 'Tip', value: INVOICE_TYPE[d.type] ?? d.type },
      ...fact('Son ödeme', dmy(d.dueDate)),
      ...(d.currency !== 'TRY' && d.rate ? [{ label: 'Kur', value: `1 ${d.currency} = ${trNumber(d.rate)} TRY` }] : []),
      ...refs('Sipariş', d.orders),
      ...refs('İrsaliye', d.dispatches),
      ...refs('İade edilen fatura', d.returns),
      ...(s
        ? [
            { label: 'Fiili sevk', value: [dmy(s.date), s.time.slice(0, 5)].filter(Boolean).join(' ') },
            ...fact('Araç plakası', s.plate),
            ...fact('Dorse plakası', s.trailers.join(', ')),
            ...fact('Sürücü', s.drivers.map((x) => x.name).join(', ')),
            ...fact('Taşıyıcı', s.carrier ? [s.carrier.name, s.carrier.taxId].filter(Boolean).join(' · ') : ''),
          ]
        : []),
    ],
    parties: [party(invoice ? 'Satıcı' : 'Gönderen', d.supplier), party('Alıcı', d.customer)],
    priced,
    lines: d.lines.map((l) => ({
      no: l.no,
      code: l.sellerCode || l.buyerCode,
      name: l.name,
      note: l.description === l.name ? '' : l.description,
      qty: `${trNumber(l.qty)} ${UNITS[l.uomCode] ?? l.uomCode}`,
      price: trNumber(l.unitPrice),
      discount: /[1-9]/.test(l.discount) ? money(l.discount) : '',
      taxes: [...l.taxes.map(taxText), ...l.withholdings.map((w) => `Tevkifat ${w.code}`)].join(', '),
      net: money(l.net),
    })),
    totals: invoice
      ? [
          { label: 'Mal ve hizmet toplamı', value: money(d.totals.lines) },
          ...(/[1-9]/.test(d.totals.discount) ? [{ label: 'İskonto', value: money(d.totals.discount) }] : []),
          ...d.taxes.map((t) => ({ label: [taxText(t), t.exemption].filter(Boolean).join(' · '), value: money(t.amount) })),
          ...d.withholdings.map((t) => ({ label: `Tevkifat ${t.code} %${trNumber(t.percent)}`, value: `−${money(t.amount)}` })),
          { label: 'Vergiler dahil', value: money(d.totals.total) },
          { label: 'Ödenecek', value: `${money(d.totals.payable)} ${d.currency}`, strong: true },
        ]
      : [],
    notes: d.notes,
  }
}
