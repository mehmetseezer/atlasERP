/**
 * Excel'den yapıştırılan bordro tablolarının okunması (ADR-0085): ayın girişleri ve ücret listesi. Sütun adları Türkçe
 * büyük küçük harfe ve şapkaya bakmadan tanınır. Saf TypeScript: I/O yok.
 */
import { foldTr, parseCsv } from '@atlas/sdk'
import { __ } from '@atlas/kernel'

export const fold = (text: string): string => foldTr(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim()

/** "1.234,56", "1,234.56", "1234.56", "1.234" → "1234.56"; okunamazsa, eksiyse ya da kuruştan küçükse undefined */
export function readAmount(text: string): string | undefined {
  const t = text.replace(/[\s\u00a0]|TL|TRY|₺/gi, '')
  if (!/^\d[\d.,]*$/.test(t)) return undefined
  const mark = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.'
  const other = mark === ',' ? '.' : ','
  const parts = t.split(mark)
  // Tek tür ayırıcı ve ardında üç hane varsa binliktir: "1.234"
  const grouped = !t.includes(other) && parts.length > 1 && parts.slice(1).every((p) => p.length === 3) && parts[0]!.length <= 3 && parts[0] !== '0'
  if (!grouped && parts.length > 2) return undefined
  const decimal = !grouped && parts.length > 1 ? parts.pop()! : ''
  const whole = parts.join('').replaceAll(other, '')
  if (!/^\d{1,13}$/.test(whole) || /[1-9]/.test(decimal.slice(2)) || !/^\d{0,6}$/.test(decimal)) return undefined
  return `${whole.replace(/^0+(?=\d)/, '')}.${`${decimal}00`.slice(0, 2)}`
}
/** Saat ve gün: "12", "7,5" */
export function readCount(text: string): string | undefined {
  const t = text.replace(/\s|saat|gün/gi, '').replace(',', '.')
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? t : undefined
}
/** "1.2.2027", "01/02/2027", "2027-02-01", "2027-02" → tarih; okunamazsa undefined */
export function readDate(text: string): string | undefined {
  const t = text.trim().split(/\s+/)[0] ?? ''
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t)
  const iso = local ? `${local[3]}-${local[2]!.padStart(2, '0')}-${local[1]!.padStart(2, '0')}` : /^\d{4}-\d{2}$/.test(t) ? `${t}-01` : t
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso)) && new Date(Date.parse(iso)).toISOString().startsWith(iso) ? iso : undefined
}

export interface PastedRow {
  /** Yapıştırılan tablodaki satır sırası, başlık 1 */
  readonly line: number
  /** Sütun anahtarı → hücre; boş hücre yoktur */
  readonly cells: ReadonlyMap<string, string>
}
export interface PastedTable {
  readonly columns: ReadonlySet<string>
  readonly ignored: readonly string[]
  readonly rows: readonly PastedRow[]
}
/** `keyOf` başlığın anahtarını döner; tanınmayan sütun okunmaz, adı `ignored` içinde verilir. */
export function readTable(text: string, keyOf: (header: string) => string | undefined): PastedTable {
  const table = text.trim() ? parseCsv(text.trim()) : []
  const columns = new Map<string, number>()
  const ignored: string[] = []
  for (const [i, cell] of (table[0] ?? []).entries()) {
    const key = keyOf(fold(cell))
    if (key && !columns.has(key)) columns.set(key, i)
    else if (cell.trim()) ignored.push(cell.trim())
  }
  const rows = table.slice(1).flatMap((cells, i): PastedRow[] => {
    const own = new Map([...columns].flatMap(([key, at]) => (cells[at]?.trim() ? [[key, cells[at]!.trim()] as const] : [])))
    return own.size ? [{ line: i + 2, cells: own }] : []
  })
  return { columns: new Set(columns.keys()), ignored, rows }
}

const PERSON = { number: /^(personel|sicil|calisan) (no|numarasi|kodu)$|^no$/, name: /^(ad(i)? soyad(i)?|adi soyadi|personel( adi)?|isim soyisim|calisan)$/ } as const
export const personColumn = (header: string): string | undefined => (PERSON.number.test(header) ? 'number' : PERSON.name.test(header) ? 'name' : undefined)

interface Named {
  readonly number: string
  readonly name: string
}
/** Satırın personelini bulur: numara varsa numarayla, yoksa adla. İkisi çelişirse satır sorunludur. */
export function personFinder<T extends Named>(people: readonly T[]): (row: PastedRow) => { readonly person?: T; readonly problem: string } {
  const numbers = new Map(people.map((p) => [fold(p.number), p]))
  const seen = new Set<T>()
  return ({ cells }) => {
    const [number, name] = [cells.get('number') ?? '', cells.get('name') ?? '']
    const named = people.filter((p) => fold(p.name) === fold(name))
    const person = number ? numbers.get(fold(number)) : named.length === 1 ? named[0] : undefined
    if (!person) return { problem: !number && !name ? __('personel yazılmamış') : !number && named.length > 1 ? __('bu adda birden çok personel var; personel no sütunu ekleyin') : __('bu ay çalışan personel bulunamadı') }
    if (number && name && fold(person.name) !== fold(name)) return { problem: __('{number} numaralı personelin adı {name}', { number, name: person.name }) }
    if (seen.has(person)) return { problem: __('listede iki kez geçiyor') }
    seen.add(person)
    return { person, problem: '' }
  }
}
