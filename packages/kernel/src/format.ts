/**
 * Kullanıcının seçtiği gösterim biçimleri (ADR-0065). Ekrana yazılan sayı ve tarih buradan geçer; saklanan metin, dosya
 * biçimi ve form girişi etkilenmez. Tercih dışarıdan bağlanır (`installPreferences`), bu dosya saf kalır.
 *
 *   Number(v).toLocaleString(numberLocale(), { … })    "1.234,56" ya da "1,234.56"
 *   amountText('1234.5')                             "1.234,50"; tutar metni yuvarlanmaz
 *   dateText('2026-12-31')                             "31.12.2026"; '2026-12' → "12.2026"
 *   dateTimeText(order.createdAt)                      "31.12.2026 14:05"
 */
import { currentLocale, SOURCE_LOCALE } from './i18n.ts'

/** Sayının yazıldığı bölge; ad, ondalık ayırıcıdır. */
export const NUMBER_FORMATS = { comma: 'tr-TR', point: 'en-GB', space: 'fr-FR' } as const
export type NumberFormat = keyof typeof NUMBER_FORMATS

/** Gün, ay ve yılın sırası ile ayırıcısı */
export const DATE_FORMATS = {
  'dmy.': { order: ['d', 'm', 'y'], separator: '.' },
  'dmy/': { order: ['d', 'm', 'y'], separator: '/' },
  'mdy/': { order: ['m', 'd', 'y'], separator: '/' },
  'ymd-': { order: ['y', 'm', 'd'], separator: '-' },
} as const
export type DateFormat = keyof typeof DATE_FORMATS

/** Listelerde seçilebilen satır sayıları */
export const PAGE_SIZES = [15, 25, 50, 100] as const
const DEFAULT_PAGE_SIZE = 50

/** Seçilmeyen biçim dile göre belirlenir. */
export interface DisplayPreferences {
  readonly numberFormat?: NumberFormat | undefined
  readonly dateFormat?: DateFormat | undefined
  readonly pageSize?: number | undefined
}

const KEY = Symbol.for('atlas.display.preferences')
const store = globalThis as unknown as Record<symbol, (() => DisplayPreferences | undefined) | undefined>

/** İsteğin tercihlerini okuyan işlev; istek dışında undefined döner. */
export function installPreferences(read: (() => DisplayPreferences | undefined) | undefined): void {
  store[KEY] = read
}
const chosen = (): DisplayPreferences => store[KEY]?.() ?? {}

export const numberFormat = (): NumberFormat => chosen().numberFormat ?? (currentLocale() === SOURCE_LOCALE ? 'comma' : 'point')
export const dateFormat = (): DateFormat => chosen().dateFormat ?? (currentLocale() === SOURCE_LOCALE ? 'dmy.' : 'dmy/')
export const pageSize = (): number => chosen().pageSize ?? DEFAULT_PAGE_SIZE

export const numberLocale = (): string => NUMBER_FORMATS[numberFormat()]

/** "2026-12-31", "2026-12" ya da zaman damgasının gün bölümü; boş değer boş metindir. */
export function dateText(iso: string | null | undefined, format: DateFormat = dateFormat()): string {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso ?? '')
  if (!m) return iso ?? ''
  const parts = { y: m[1], m: m[2], d: m[3] }
  const { order, separator } = DATE_FORMATS[format]
  return order.map((p) => parts[p]).filter(Boolean).join(separator)
}

/** Binlik ve ondalık ayırıcı */
const SEPARATORS = { comma: ['.', ','], point: [',', '.'], space: ['\u202f', ','] } as const
/** "12.50" → "12,50": basamaklar korunur, binlik ayırıcı eklenmez (form alanında da kullanılabilir). */
export const decimalText = (value: string, format: NumberFormat = numberFormat()): string => value.replace('.', SEPARATORS[format][1])

export interface AmountOptions {
  /** En az ve en çok ondalık hane; fazlası kesilir, aradaki sıfırlar yazılmaz */
  readonly min?: number
  readonly max?: number
  readonly format?: NumberFormat
}
/** "-1234.5" → "−1.234,50": tutar kayan noktalı sayıya çevrilmeden biçimlenir; sayı olmayan metin olduğu gibi döner. */
export function amountText(value: string, { min = 2, max = Math.max(min, 2), format = numberFormat() }: AmountOptions = {}): string {
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(value)
  if (!m) return value
  const [group, point] = SEPARATORS[format]
  const fraction = (m[3] ?? '').slice(0, max).replace(/0+$/, '').padEnd(min, '0')
  return `${m[1] ? '−' : ''}${m[2]!.replace(/\B(?=(\d{3})+$)/g, group)}${fraction ? point + fraction : ''}`
}

const clocks = new Map<string, Intl.DateTimeFormat>()
/** Anın yerel günü ve saati */
export function dateTimeText(at: Date | string | null | undefined, { timeZone = 'Europe/Istanbul', time = true }: { readonly timeZone?: string; readonly time?: boolean } = {}): string {
  if (!at) return ''
  const date = at instanceof Date ? at : new Date(at)
  if (Number.isNaN(date.getTime())) return String(at)
  let clock = clocks.get(timeZone)
  // "2026-12-31 14:05"
  if (!clock) clocks.set(timeZone, (clock = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' })))
  const [day = '', hour = ''] = clock.format(date).split(' ')
  return time ? `${dateText(day)} ${hour}` : dateText(day)
}
