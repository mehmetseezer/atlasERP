/**
 * Kullanıcının sayı ve tarih biçimi (ADR-0065). Yerleşim, sunucudaki biçimi `atlas-format` etiketine yazar; tablo, grafik
 * ve takvim aynı düzeni buradan okur. Etiket yoksa Türkçe düzen geçerlidir.
 */
const ORDERS = { 'dmy.': ['d', 'm', 'y', '.'], 'dmy/': ['d', 'm', 'y', '/'], 'mdy/': ['m', 'd', 'y', '/'], 'ymd-': ['y', 'm', 'd', '-'] }
const DEFAULT = { number: 'tr-TR', date: 'dmy.' }

/** @type {{ number: string, date: string } | undefined} */
let current

function read() {
  try {
    const chosen = JSON.parse(globalThis.document?.querySelector('meta[name="atlas-format"]')?.content || '{}')
    return { number: chosen.number || DEFAULT.number, date: ORDERS[chosen.date] ? chosen.date : DEFAULT.date }
  } catch {
    return DEFAULT
  }
}
const format = () => (current ??= read())

/** Biçimi elle belirler; verilmezse sayfadaki etiket yeniden okunur (testler için). */
export function useFormat(next) {
  current = next && { ...DEFAULT, ...next }
}

export const numberLocale = () => format().number
export const decimalSign = () => (numberLocale() === 'en-GB' ? '.' : ',')
export const dateOrder = () => ORDERS[format().date].slice(0, 3)

/** "2026-12-31" → "31.12.2026", "2026-12" → "12.2026" */
export function dateText(iso) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso ?? '')
  if (!m) return ''
  const parts = { y: m[1], m: m[2], d: m[3] }
  return dateOrder().map((p) => parts[p]).filter(Boolean).join(ORDERS[format().date][3])
}

/** Metnin başındaki tarih → ISO; bu düzende tarih yoksa boş metin. */
export function leadingDate(text) {
  const [a, b, c, separator] = ORDERS[format().date]
  const width = (p) => `(?<${p}>\\d{${p === 'y' ? 4 : 2}})`
  const m = new RegExp(`^${width(a)}[${separator}]${width(b)}[${separator}]${width(c)}(?!\\d)`).exec(text)
  return m ? `${m.groups.y}-${m.groups.m}-${m.groups.d}` : ''
}

/** Anın yerel günü ve saati */
export function dateTimeText(at) {
  const d = new Date(at)
  const pad = (n) => String(n).padStart(2, '0')
  return `${dateText(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
