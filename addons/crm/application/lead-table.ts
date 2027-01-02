/**
 * Excel'den yapıştırılan aday listesinin okunması (ADR-0084). Saf TypeScript: I/O yok; kayıtlı kaynak, kampanya ve kullanıcıyla
 * eşleştirmeyi application/lead-import.ts yapar.
 */
import { foldTr, parseCsv } from '@atlas/sdk'
import { LeadCompanySizeOptions, LeadIndustryOptions, type LeadCompanySize, type LeadIndustry } from '../contracts/lead.ts'

const HEADERS = {
  company: /^(sirket|sirketi|sirket adi|firma|firma adi|unvan|unvani|kurum|kurum adi|musteri|company|company name)$/,
  contact: /^(kisi|ilgili|ilgili kisi|yetkili|yetkili kisi|ad soyad|adi soyadi|isim|isim soyisim|contact|name|full name)$/,
  phone: /^(telefon|telefonu|telefon no|tel|tel no|cep|cep telefonu|gsm|phone)$/,
  email: /^(e posta|eposta|e posta adresi|email|e mail|mail)$/,
  title: /^(konu|baslik|ilgilendigi urun|urun)$/,
  message: /^(talep|talebi|not|notlar|aciklama|mesaj)$/,
  industry: /^(sektor|sektoru|faaliyet alani)$/,
  size: /^(buyukluk|sirket buyuklugu|firma buyuklugu|olcek)$/,
  taxNumber: /^(vergi no|vergi numarasi|vkn|tckn|vkn tckn)$/,
  source: /^(kaynak|kaynagi)$/,
  campaign: /^(kampanya|kampanyasi)$/,
  owner: /^(sahip|sahibi|sorumlu|temsilci|satis temsilcisi|plasiyer)$/,
  consent: /^(pazarlama rizasi|pazarlama izni|izin|riza|iletisim izni)$/,
} as const
export type LeadColumn = keyof typeof HEADERS
export interface LeadTableRow {
  /** Yapıştırılan tablodaki satır sırası, başlık 1 */
  readonly line: number
  readonly cells: Readonly<Record<LeadColumn, string>>
}
export interface LeadTable {
  readonly rows: readonly LeadTableRow[]
  readonly missing: 'empty' | 'company' | null
}

const fold = (text: string) => foldTr(text).normalize('NFD').replace(/\p{M}/gu, '')
/** Karşılaştırma: büyük küçük harf, şapka, noktalama ve fazla boşluk sayılmaz. */
export const sameText = (text: string): string => fold(text).replace(/[^a-z0-9]+/g, ' ').trim()
const KEYS = Object.keys(HEADERS) as LeadColumn[]

export function readLeadTable(text: string): LeadTable {
  const table = text.trim() ? parseCsv(text.trim()) : []
  if (!table.length) return { rows: [], missing: 'empty' }
  const columns = new Map<LeadColumn, number>()
  for (const [i, cell] of table[0]!.entries()) {
    const key = KEYS.find((k) => !columns.has(k) && HEADERS[k].test(sameText(cell)))
    if (key) columns.set(key, i)
  }
  if (!columns.has('company')) return { rows: [], missing: 'company' }
  const rows = table.slice(1).flatMap((cells, i): LeadTableRow[] =>
    cells.some((c) => c.trim())
      ? [{ line: i + 2, cells: Object.fromEntries(KEYS.map((k) => [k, columns.has(k) ? (cells[columns.get(k)!] ?? '').trim() : ''])) as Record<LeadColumn, string> }]
      : []
  )
  return { rows, missing: rows.length ? null : 'empty' }
}

/** Boş hücre undefined, tanınmayan değer null. `aliases`: listede başka yazılan değerler */
function choice<T extends string>(text: string, options: ReadonlyArray<{ readonly value: T; readonly label: string }>, aliases: Readonly<Record<string, T>> = {}): T | null | undefined {
  const t = sameText(text)
  if (!t) return undefined
  return options.find((o) => o.value === t || sameText(o.label) === t)?.value ?? aliases[t] ?? null
}
export const readIndustry = (text: string) => choice<LeadIndustry>(text, LeadIndustryOptions)
export const readCompanySize = (text: string) => choice<LeadCompanySize>(text, LeadCompanySizeOptions, { mikro: 'micro', kucuk: 'small', orta: 'medium', buyuk: 'large' })
/** Boş hücre "hayır"dır: yazılmamış rıza verilmiş sayılmaz. */
export function readConsent(text: string): boolean | null {
  const t = sameText(text)
  if (!t || /^(hayir|h|yok|0|false|no|verilmedi)$/.test(t)) return false
  return /^(evet|e|var|1|true|yes|x|verildi)$/.test(t) ? true : null
}
