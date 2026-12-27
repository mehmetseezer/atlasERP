/** Okunmuş belgenin görünümü; kayıt sayfası, önizleme ve PDF aynı modeli kullanır. Metinler burada biçimlenir. */
import { __, translated } from '@atlas/kernel'
import type { PrintDocument } from '@atlas/sdk'
import type { DocumentContentDto, DocumentPartyDto, DocumentReferenceDto, DocumentTaxDto } from '../contracts/index.ts'

export const PROFILE: Record<string, string> = translated({
  TEMELFATURA: 'Temel fatura',
  TICARIFATURA: 'Ticari fatura',
  EARSIVFATURA: 'e-Arşiv',
  TEMELIRSALIYE: 'Temel irsaliye',
})
export const INVOICE_TYPE: Record<string, string> = translated({
  SATIS: 'Satış',
  IADE: 'İade',
  TEVKIFAT: 'Tevkifat',
  ISTISNA: 'İstisna',
  OZELMATRAH: 'Özel matrah',
  IHRACKAYITLI: 'İhraç kayıtlı',
  SEVK: 'Sevk',
  MATBUDAN: 'Matbudan',
})
/** "1234.5" → "1.234,50" (yalnızca gösterim) */
export function trMoney(value: string): string {
  const neg = value.startsWith('-')
  const [i = '0', f = ''] = (neg ? value.slice(1) : value).split('.')
  return `${neg ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${f.padEnd(2, '0').slice(0, 2)}`
}
export const dmy = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')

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

const UNITS: Readonly<Record<string, string>> = translated({ C62: 'adet', NIU: 'adet', KGM: 'kg', GRM: 'g', MTR: 'm', MTK: 'm²', MTQ: 'm³', LTR: 'lt', HUR: 'saat', DAY: 'gün', TNE: 'ton', SET: 'takım', PA: 'paket', BX: 'kutu', KWH: 'kWh' })

export function contentView(d: DocumentContentDto): ContentView {
  const money = (v: string) => trMoney(v)
  const fact = (label: string, value: string) => (value ? [{ label, value }] : [])
  const invoice = d.kind === 'invoice'
  const priced = invoice || d.lines.some((l) => /[1-9]/.test(l.unitPrice))
  const s = d.shipment
  return {
    title: invoice ? (d.profile === 'EARSIVFATURA' ? __('e-Arşiv fatura') : __('e-Fatura')) : __('e-İrsaliye'),
    number: d.number,
    facts: [
      { label: __('Belge no'), value: d.number },
      { label: __('ETTN'), value: d.uuid },
      { label: __('Tarih'), value: [dmy(d.issueDate), d.issueTime.slice(0, 5)].filter(Boolean).join(' ') },
      { label: __('Senaryo'), value: PROFILE[d.profile] ?? d.profile },
      { label: __('Tip'), value: INVOICE_TYPE[d.type] ?? d.type },
      ...fact(__('Son ödeme'), dmy(d.dueDate)),
      ...(d.currency !== 'TRY' && d.rate ? [{ label: __('Kur'), value: `1 ${d.currency} = ${trNumber(d.rate)} TRY` }] : []),
      ...refs(__('Sipariş'), d.orders),
      ...refs(__('İrsaliye'), d.dispatches),
      ...refs(__('İade edilen fatura'), d.returns),
      ...(s
        ? [
            { label: __('Fiili sevk'), value: [dmy(s.date), s.time.slice(0, 5)].filter(Boolean).join(' ') },
            ...fact(__('Araç plakası'), s.plate),
            ...fact(__('Dorse plakası'), s.trailers.join(', ')),
            ...fact(__('Sürücü'), s.drivers.map((x) => x.name).join(', ')),
            ...fact(__('Taşıyıcı'), s.carrier ? [s.carrier.name, s.carrier.taxId].filter(Boolean).join(' · ') : ''),
          ]
        : []),
    ],
    parties: [party(invoice ? __('Satıcı') : __('Gönderen'), d.supplier), party(__('Alıcı'), d.customer)],
    priced,
    lines: d.lines.map((l) => ({
      no: l.no,
      code: l.sellerCode || l.buyerCode,
      name: l.name,
      note: l.description === l.name ? '' : l.description,
      qty: `${trNumber(l.qty)} ${UNITS[l.uomCode] ?? l.uomCode}`,
      price: trNumber(l.unitPrice),
      discount: /[1-9]/.test(l.discount) ? money(l.discount) : '',
      taxes: [...l.taxes.map(taxText), ...l.withholdings.map((w) => __('Tevkifat {code}', { code: w.code }))].join(', '),
      net: money(l.net),
    })),
    totals: invoice
      ? [
          { label: __('Mal ve hizmet toplamı'), value: money(d.totals.lines) },
          ...(/[1-9]/.test(d.totals.discount) ? [{ label: __('İskonto'), value: money(d.totals.discount) }] : []),
          ...d.taxes.map((t) => ({ label: [taxText(t), t.exemption].filter(Boolean).join(' · '), value: money(t.amount) })),
          ...d.withholdings.map((t) => ({ label: __('Tevkifat {code} %{percent}', { code: t.code, percent: trNumber(t.percent) }), value: `−${money(t.amount)}` })),
          { label: __('Vergiler dahil'), value: money(d.totals.total) },
          { label: __('Ödenecek'), value: `${money(d.totals.payable)} ${d.currency}`, strong: true },
        ]
      : [],
    notes: d.notes,
  }
}

/** Karekodun alanları GİB'in belge görüntüsündeki adlarla yazılır (irsaliye.xslt); tutarlar noktalıdır. */
function qrText(d: DocumentContentDto): string {
  const common = { vkntckn: d.supplier.taxId, avkntckn: d.customer.taxId, senaryo: d.profile, tip: d.type, tarih: d.issueDate, no: d.number, ettn: d.uuid }
  if (d.kind === 'despatch')
    return JSON.stringify({ ...common, sevktarihi: d.shipment?.date ?? '', sevkzamani: d.shipment?.time ?? '', tasiyicivkn: d.shipment?.carrier?.taxId ?? '', plaka: d.shipment?.plate ?? '' })
  const vat = d.taxes.filter((t) => t.code === '0015')
  return JSON.stringify({
    ...common,
    parabirimi: d.currency,
    malhizmettoplam: d.totals.lines,
    ...Object.fromEntries(vat.flatMap((t) => [[`kdvmatrah(${t.percent})`, t.base], [`hesaplanankdv(${t.percent})`, t.amount]])),
    vergidahil: d.totals.total,
    odenecek: d.totals.payable,
  })
}
/** Belgenin A4 çıktısı; hukuken geçerli olan XML'dir, çıktı onun okunur görüntüsüdür. */
export function printContent(d: DocumentContentDto): PrintDocument {
  const v = contentView(d)
  const [issuer, customer] = v.parties
  return {
    title: v.title,
    number: v.number,
    issuer: { name: issuer!.name, lines: issuer!.lines },
    parties: [customer!],
    facts: v.facts.slice(1),
    table: {
      columns: [
        { label: '#' },
        { label: __('Mal / hizmet'), fill: true },
        { label: __('Miktar'), align: 'right' },
        ...(v.priced ? ([{ label: __('Birim fiyat'), align: 'right' }, { label: __('İskonto'), align: 'right' }, { label: __('Vergi') }, { label: __('Tutar'), align: 'right' }] as const) : []),
      ],
      rows: v.lines.map((l) => ({
        cells: [l.no, [[l.code, l.name].filter(Boolean).join(' · '), l.note].filter(Boolean).join('\n'), l.qty, ...(v.priced ? [l.price, l.discount, l.taxes, l.net] : [])],
      })),
    },
    totals: v.totals,
    ...(v.notes.length ? { notes: [{ title: __('Notlar'), text: v.notes.join('\n') }] } : {}),
    qr: qrText(d),
    footer: __('Bu çıktı elektronik belgenin görüntüsüdür; hukuken geçerli olan XML dosyasıdır.'),
  }
}
