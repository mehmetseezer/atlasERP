/**
 * Ürün kuralları (Modül Kitapçığı product, "İş kuralları"). Saf fonksiyonlar: barkod kontrol
 * hanesi, varyant kombinasyonları ve kodları, ondalık miktarların oransal çevrimi (float yok).
 */
import { __ } from '@atlas/kernel'

export const PRODUCT_TYPES = ['stockable', 'consumable', 'service'] as const
export type ProductType = (typeof PRODUCT_TYPES)[number]
export const TRACKING_TYPES = ['none', 'lot', 'serial'] as const
export type TrackingType = (typeof TRACKING_TYPES)[number]
export const LIFECYCLES = ['draft', 'active', 'phase_out', 'obsolete'] as const
export type Lifecycle = (typeof LIFECYCLES)[number]
export const BARCODE_TYPES = ['ean13', 'ean8', 'upc', 'code128', 'internal'] as const
export type BarcodeType = (typeof BARCODE_TYPES)[number]
export const ATTRIBUTE_DISPLAYS = ['select', 'color', 'radio'] as const
export type AttributeDisplay = (typeof ATTRIBUTE_DISPLAYS)[number]

export const PRODUCT_CODE = /^[A-Z0-9][A-Z0-9._-]{0,39}$/
export const VALUE_CODE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/
export const GTIP = /^\d{12}$/

/** GS1 kontrol hanesi: sağdan sola 3,1,3,… ağırlıkları (EAN-13, EAN-8, UPC-A için ortak). */
export function gs1CheckDigit(body: string): number {
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i])
    sum += digit * (i % 2 === 0 ? 3 : 1)
  }
  return (10 - (sum % 10)) % 10
}

const GS1_LENGTH: Partial<Record<BarcodeType, number>> = { ean13: 13, ean8: 8, upc: 12 }

/** Barkodu türüne göre doğrular; hata metni ya da undefined döner. */
export function barcodeError(type: BarcodeType, barcode: string): string | undefined {
  const length = GS1_LENGTH[type]
  if (length) {
    if (!new RegExp(`^\\d{${length}}$`).test(barcode)) return __('{count} haneli rakam olmalı', { count: length })
    const check = gs1CheckDigit(barcode.slice(0, -1))
    if (check !== Number(barcode.at(-1))) return __('kontrol hanesi hatalı (olması gereken {check})', { check })
    return undefined
  }
  if (type === 'code128')
    return /^[\x20-\x7E]{1,48}$/.test(barcode) ? undefined : __('en çok 48 yazdırılabilir ASCII karakter')
  return /^[A-Z0-9-]{1,48}$/.test(barcode) ? undefined : __('büyük harf, rakam ve - (en çok 48)')
}

/** Özellik değerlerinin kartezyen çarpımı (kabul 1: Renk (3) × Beden (4) = 12 kombinasyon). */
export function cartesian<T>(groups: readonly (readonly T[])[]): T[][] {
  return groups.reduce<T[][]>((acc, group) => acc.flatMap((combo) => group.map((v) => [...combo, v])), [[]])
}

/** Kombinasyon anahtarı: sıralı değer kimlikleri. */
export const combinationKey = (valueIds: readonly string[]): string => [...valueIds].sort().join(',')

/**
 * Varyant kodu (ör. TSHIRT-KRM-M). Şablon `{kod}` ve özellik adlarını (`{renk}`, `{beden}`) taşır;
 * şablonda geçmeyen değer kodları sırayla sona `-` ile eklenir. Varsayılan şablon `{kod}`.
 */
export function variantCode(
  templateCode: string,
  values: ReadonlyArray<{ readonly attribute: string; readonly code: string }>,
  pattern = '{kod}'
): string {
  const key = (name: string) => name.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/\s+/g, '')
  const byName = new Map(values.map((v) => [key(v.attribute), v.code]))
  const used = new Set<string>()
  let code = pattern.replace(/\{([^}]+)\}/g, (_, raw: string) => {
    const name = key(raw)
    if (name === 'kod') return templateCode
    const value = byName.get(name)
    if (value === undefined) return ''
    used.add(name)
    return value
  })
  for (const v of values) if (!used.has(key(v.attribute))) code += `-${v.code}`
  return code.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')
}

/** Değer adından kod önerisi (Kırmızı → KIRMIZI). */
export function suggestValueCode(name: string): string {
  const map: Record<string, string> = { ç: 'C', ğ: 'G', ı: 'I', i: 'I', ö: 'O', ş: 'S', ü: 'U' }
  return (
    name
      .toLocaleLowerCase('tr')
      .replace(/[çğıiöşü]/g, (c) => map[c] ?? c)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'X'
  )
}

// --- Ondalık ve oran -------------------------------------------------------------------------

export interface Ratio {
  readonly n: bigint
  readonly d: bigint
}

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y) [x, y] = [y, x % y]
  return x || 1n
}

export const ratio = (n: bigint, d: bigint): Ratio => {
  if (d === 0n) throw new Error('sıfıra bölme')
  const sign = d < 0n ? -1n : 1n
  const g = gcd(n, d)
  return { n: (sign * n) / g, d: (sign * d) / g }
}
export const mul = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.n, a.d * b.d)
export const add = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.d + b.n * a.d, a.d * b.d)
export const div = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.d, a.d * b.n)

/** "12", "0,25", "1.5" → oran; geçersiz ya da çok uzunsa undefined. */
export function parseDecimal(text: string, maxScale = 6): Ratio | undefined {
  const t = text.trim().replace(',', '.')
  const m = /^(-?)(\d{1,12})(?:\.(\d+))?$/.exec(t)
  if (!m) return undefined
  const fraction = m[3] ?? ''
  if (fraction.length > maxScale) return undefined
  const n = BigInt(`${m[1]}${m[2]}${fraction}`)
  return ratio(n, 10n ** BigInt(fraction.length))
}

/** Oranı ölçek basamağa yarım yukarı yuvarlayarak noktalı metne çevirir. */
export function formatRatio(r: Ratio, scale: number): string {
  const factor = 10n ** BigInt(scale)
  const neg = r.n < 0n
  const abs = neg ? -r.n : r.n
  let scaled = (abs * factor) / r.d
  if (((abs * factor) % r.d) * 2n >= r.d) scaled += 1n
  const digits = scaled.toString().padStart(scale + 1, '0')
  const text = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
  return neg && scaled !== 0n ? `-${text}` : text
}

/** Ondalık metni sadeleştirir ("12.000" → "12", "0.250" → "0.25"). */
export function normalizeDecimal(text: string, maxScale = 6): string | undefined {
  const r = parseDecimal(text, maxScale)
  if (!r || r.n <= 0n) return undefined
  return formatRatio(r, maxScale).replace(/\.?0+$/, '')
}

export interface UnitInfo {
  readonly code: string
  readonly categoryCode: string
  readonly convertible: boolean
  /** 1 birim = numerator / denominator referans birim */
  readonly factor: Ratio
  readonly rounding: number
}

export interface Conversion {
  readonly from: string
  readonly to: string
  /** 1 from = factor to */
  readonly factor: Ratio
}

/**
 * Her birimin stok birimi cinsinden karşılığı. Stok birimiyle aynı ve çevrilebilir kategorideki
 * birimler base oranıyla, diğerleri ürüne özel çevrim zinciriyle bulunur (iş kuralı 3).
 */
export function unitRatios(
  stock: UnitInfo,
  units: ReadonlyMap<string, UnitInfo>,
  conversions: readonly Conversion[]
): Map<string, Ratio> {
  const known = new Map<string, Ratio>([[stock.code, ratio(1n, 1n)]])
  const sameCategory = (code: string): Ratio | undefined => {
    const u = units.get(code)
    if (!u || !u.convertible || !stock.convertible || u.categoryCode !== stock.categoryCode) return undefined
    return div(u.factor, stock.factor)
  }
  for (const code of units.keys()) {
    const r = sameCategory(code)
    if (r) known.set(code, r)
  }
  // Ürüne özel çevrimleri, yeni birim bulunmayana kadar yay; bulunan birimin kategorisindeki diğer birimleri de ekle.
  let changed = true
  while (changed) {
    changed = false
    const learn = (code: string, r: Ratio) => {
      if (known.has(code)) return
      known.set(code, r)
      changed = true
      const u = units.get(code)
      if (!u?.convertible) return
      for (const other of units.values()) {
        if (
          other.code !== code &&
          other.convertible &&
          other.categoryCode === u.categoryCode &&
          !known.has(other.code)
        ) {
          known.set(other.code, mul(r, div(other.factor, u.factor)))
        }
      }
    }
    for (const c of conversions) {
      const from = known.get(c.from)
      const to = known.get(c.to)
      if (to && !from) learn(c.from, mul(c.factor, to))
      else if (from && !to) learn(c.to, div(from, c.factor))
    }
  }
  return known
}
