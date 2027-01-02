/**
 * Excel'den yapıştırılan personel listesinin okunması (ADR-0083). Saf TypeScript: I/O yok; alanın doğruluğuna
 * (TCKN, var olan departman) application/people-import.ts bakar.
 */
import { foldTr, parseCsv } from '@atlas/sdk'
import { isDate } from '../domain/leave.ts'

const HEADERS = {
  name: /^(ad(i)? soyad(i)?|adi soyadi|personel( adi)?|isim soyisim|calisan)$/,
  first: /^(ad|adi|isim)$/,
  last: /^(soyad|soyadi|soyisim)$/,
  nationalId: /^(tckn|tc|t c|tc no|tc kimlik( no| numarasi)?|t c kimlik( no| numarasi)?|kimlik no)$/,
  birth: /^dogum( tarihi| t)?$/,
  start: /^(ise giris( tarihi)?|giris tarihi|ise baslama( tarihi)?|baslama tarihi)$/,
  department: /^(departman|bolum|birim)$/,
  position: /^(pozisyon|unvan|unvani|gorev|gorevi)$/,
  manager: /^(yonetici|yoneticisi|amir|amiri)$/,
  gender: /^cinsiyet(i)?$/,
  marital: /^medeni (hal|hali|durum|durumu)$/,
  children: /^cocuk( sayisi)?$/,
  phone: /^(telefon|telefonu|cep( telefonu)?|gsm|telefon no)$/,
  email: /^(e posta|eposta|email|e mail|mail)$/,
  address: /^adres(i)?$/,
  iban: /^(iban|iban no|banka hesabi)$/,
  sgkNo: /^(sgk( sicil)?( no| numarasi)?|sigorta( sicil)? no)$/,
  workType: /^calisma sekli$/,
  leave: /^(kalan( yillik)? izin( gunu)?|izin bakiyesi|devreden izin|yillik izin bakiyesi)$/,
} as const
export type PeopleColumn = keyof typeof HEADERS
export interface PeopleRow {
  /** Yapıştırılan tablodaki satır sırası, başlık 1 */
  readonly line: number
  readonly cells: Readonly<Record<PeopleColumn, string>>
}
export interface PeopleTable {
  readonly rows: readonly PeopleRow[]
  /** Bulunamayan zorunlu sütunlar; tablo boşsa 'empty' */
  readonly missing: readonly (PeopleColumn | 'empty')[]
}

const fold = (text: string) => foldTr(text).normalize('NFD').replace(/\p{M}/gu, '')
const head = (cell: string) => fold(cell).replace(/[^a-z0-9]+/g, ' ').trim()
const KEYS = Object.keys(HEADERS) as PeopleColumn[]

export function readPeopleTable(text: string): PeopleTable {
  const table = text.trim() ? parseCsv(text.trim()) : []
  if (!table.length) return { rows: [], missing: ['empty'] }
  const columns = new Map<PeopleColumn, number>()
  for (const [i, cell] of table[0]!.entries()) {
    const key = KEYS.find((k) => !columns.has(k) && HEADERS[k].test(head(cell)))
    if (key) columns.set(key, i)
  }
  const missing: PeopleColumn[] = [...(columns.has('name') || (columns.has('first') && columns.has('last')) ? [] : (['name'] as const)), ...(['birth', 'start', 'department', 'position'] as const).filter((k) => !columns.has(k))]
  if (missing.length) return { rows: [], missing }
  const rows = table.slice(1).flatMap((cells, i): PeopleRow[] => {
    if (!cells.some((c) => c.trim())) return []
    const values = Object.fromEntries(KEYS.map((k) => [k, columns.has(k) ? (cells[columns.get(k)!] ?? '').trim() : ''])) as Record<PeopleColumn, string>
    if (!values.first && !values.last) {
      // Son kelime soyaddır.
      const words = values.name.split(/\s+/).filter(Boolean)
      values.last = words.length > 1 ? words.pop()! : ''
      values.first = words.join(' ')
    }
    values.name = `${values.first} ${values.last}`.trim()
    return [{ line: i + 2, cells: values }]
  })
  return { rows, missing: rows.length ? [] : ['empty'] }
}

/** "1.2.2020", "01/02/2020", "2020-02-01" → "2020-02-01"; okunamazsa undefined */
export function readDate(text: string): string | undefined {
  const t = text.trim().split(/\s+/)[0] ?? ''
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t)
  const iso = local ? `${local[3]}-${local[2]!.padStart(2, '0')}-${local[1]!.padStart(2, '0')}` : t
  return isDate(iso) ? iso : undefined
}
/** Gün sayısı: "12", "12,5", "-3"; okunamazsa undefined */
export function readDays(text: string): string | undefined {
  const t = text.replace(/\s|gün/gi, '').replace(',', '.')
  return /^-?\d{1,4}(\.\d{1,2})?$/.test(t) ? t : undefined
}
/** Boş hücre undefined, tanınmayan değer null */
function choice<T extends string>(text: string, options: ReadonlyArray<readonly [RegExp, T]>): T | null | undefined {
  const t = head(text)
  return t ? (options.find(([pattern]) => pattern.test(t))?.[1] ?? null) : undefined
}
export const readGender = (t: string) => choice(t, [[/^(k|kadin|bayan)$/, 'female'], [/^(e|erkek|bay)$/, 'male']] as const)
export const readMarital = (t: string) => choice(t, [[/^(evli)$/, 'married'], [/^(bekar|bosanmis|dul)$/, 'single']] as const)
export const readWorkType = (t: string) => choice(t, [[/^(tam|tam zamanli|tam sureli)$/, 'full'], [/^(yari|yari zamanli|kismi|kismi sureli|part time)$/, 'part'], [/^(uzaktan|remote)$/, 'remote']] as const)
/** Ad karşılaştırması: büyük küçük harf, şapka ve fazla boşluk sayılmaz. */
export const sameName = (text: string): string => fold(text).replace(/\s+/g, ' ').trim()
