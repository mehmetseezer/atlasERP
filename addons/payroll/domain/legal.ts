/**
 * Yasal parametreler (Modül Kitapçığı payroll, iş kuralı 1): kodların biçimi, tarihe göre seçim ve hesapların
 * beklediği tipli değerler. Hiçbir oran ya da tutar burada yazılı değildir. Saf TypeScript: I/O yok.
 */
import { DomainError, Money, ratio, type Ratio, __ } from '@atlas/kernel'

export const CURRENCY = 'TRY'
export const tl = (text: string | null | undefined): Money => Money.parse(text || '0', CURRENCY)
export const ZERO = Money.zero(CURRENCY)
export const sum = (amounts: readonly Money[]): Money => amounts.reduce((a, b) => a.add(b), ZERO)
export const min = (a: Money, b: Money): Money => (a.compare(b) <= 0 ? a : b)
export const max = (a: Money, b: Money): Money => (a.compare(b) >= 0 ? a : b)

const NUMBER = /^\d{1,12}([.,]\d{1,4})?$/
/** Ondalık metni tam sayı orana çevirir: rate('7.5', 100) = %7,5 */
export function rate(text: string, per = 1): Ratio {
  const [whole = '0', fraction = ''] = text.replace(',', '.').split('.')
  return ratio(Number(whole + fraction), 10 ** fraction.length * per)
}

type Kind = 'money' | 'number' | 'tariff' | 'notice'
export const PARAMETER_KINDS = {
  asgari_ucret_brut: 'money',
  sgk_tavan_katsayi: 'number',
  sgk_isci_orani: 'number',
  sgk_isveren_orani: 'number',
  issizlik_isci: 'number',
  issizlik_isveren: 'number',
  sgdp_isci_orani: 'number',
  sgdp_isveren_orani: 'number',
  cirak_matrah_orani: 'number',
  cirak_isveren_orani: 'number',
  gv_dilimleri: 'tariff',
  damga_orani: 'number',
  engellilik_1: 'money',
  engellilik_2: 'money',
  engellilik_3: 'money',
  yemek_istisna_sgk: 'money',
  yemek_istisna_gv: 'money',
  sigorta_indirim_orani: 'number',
  fazla_mesai_orani: 'number',
  fazla_sure_orani: 'number',
  icra_azami_oran: 'number',
  kidem_tavani: 'money',
  ihbar_sureleri: 'notice',
} as const satisfies Record<string, Kind>
export type ParameterCode = keyof typeof PARAMETER_KINDS

export interface Bracket {
  /** Dilimin üst sınırı; son dilimde null */
  readonly upTo: string | null
  readonly value: string
}

/** "190000:15; 400000:20; *:40": üst sınır ve oran; sınırlar artar, son dilim `*` olur. */
export function parseBrackets(text: string): Bracket[] {
  const rows = text.split(';').map((p) => p.trim()).filter(Boolean).map((p) => p.split(':').map((x) => x.trim().replace(',', '.')))
  const out: Bracket[] = []
  let last = 0
  for (const [i, [bound = '', value = '', ...rest]] of rows.entries()) {
    const open = bound === '*'
    if (rest.length || !NUMBER.test(value) || (!open && !NUMBER.test(bound)) || open !== (i === rows.length - 1)) throw new DomainError(__('dilimler "üst sınır:değer; … ; *:değer" biçiminde olmalı'))
    if (!open && Number(bound) <= last) throw new DomainError(__('dilim sınırları artan sırada olmalı'))
    last = Number(bound)
    out.push({ upTo: open ? null : bound, value })
  }
  if (!out.length) throw new DomainError(__('en az bir dilim gerekli'))
  return out
}

/** Değerin biçim hatası; doğruysa undefined */
export function parameterIssue(code: ParameterCode, value: string): string | undefined {
  const kind: Kind = PARAMETER_KINDS[code]
  if (kind === 'tariff' || kind === 'notice') {
    try {
      const rows = parseBrackets(value)
      return kind === 'tariff' && rows.some((b) => Number(b.value) > 100) ? __('oran 100’den büyük olamaz') : undefined
    } catch (error) {
      return (error as Error).message
    }
  }
  return NUMBER.test(value) ? undefined : __('sıfır ya da büyük sayı (en çok 4 ondalık)')
}

export interface ParameterVersion {
  readonly name: string
  readonly validFrom: string
  readonly validTo: string | null
  readonly value: string
}

/** Parametreler bir tarihte. Eksik değer hesaplanmaz; `missing` eksik kodları verir. */
export class Legal {
  readonly #values: ReadonlyMap<string, string>
  readonly date: string

  constructor(versions: readonly ParameterVersion[], date: string) {
    this.date = date
    const valid = versions.filter((v) => v.validFrom <= date && (!v.validTo || v.validTo >= date)).sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1))
    this.#values = new Map(valid.map((v) => [v.name, v.value]))
  }
  missing(codes: Iterable<ParameterCode>): ParameterCode[] {
    return [...new Set(codes)].filter((c) => !this.#values.has(c))
  }
  text(code: ParameterCode): string {
    const value = this.#values.get(code)
    if (value === undefined) throw new DomainError(__('"{code}" parametresinin {date} tarihinde geçerli değeri yok.', { code, date: this.date }))
    return value
  }
  money(code: ParameterCode): Money {
    return tl(this.text(code).replace(',', '.'))
  }
  percent(code: ParameterCode): Ratio {
    return rate(this.text(code), 100)
  }
  brackets(code: ParameterCode): Bracket[] {
    return parseBrackets(this.text(code))
  }
}

/** Kümülatif matrahın toplam vergisi; her dilim kendi oranıyla, toplam kuruşa yuvarlanır. */
export function tariffTax(base: Money, tariff: readonly Bracket[]): Money {
  let tax = 0n
  const SCALE = 1_000_000n // yüzde × 10^4
  let lower = 0
  for (const b of tariff) {
    const upper = b.upTo === null ? base.amount : Math.min(base.amount, tl(b.upTo).amount)
    if (upper <= lower) break
    const r = rate(b.value, 100)
    tax += (BigInt(upper - lower) * BigInt(r.numerator) * SCALE) / BigInt(r.denominator)
    lower = upper
  }
  return Money.of(Number((tax + SCALE / 2n) / SCALE), CURRENCY)
}

/** Ayın vergisi: önceki matrahla birlikte bulunan toplam vergi eksi öncekilerin vergisi (iş kuralı 3). */
export const monthlyTax = (prior: Money, base: Money, tariff: readonly Bracket[]): Money => tariffTax(prior.add(base), tariff).subtract(tariffTax(prior, tariff))
