/**
 * İskonto anlaşması seçimi ve kâr marjı (Modül Kitapçığı sales, iş kuralı 2 ve "Ayarlar"). Saf TypeScript, I/O yok.
 */
import { Money, Quantity, ratio, type Ratio } from '@atlas/kernel'
import { chainDiscount, parsePercent, percentText } from './sales.ts'

export interface AgreementRule {
  readonly code: string
  readonly customerScope: string
  readonly partnerGroupId: string | null
  readonly customerId: string | null
  readonly productScope: string
  readonly categoryId: string | null
  readonly variantId: string | null
  readonly percent: string
  readonly minQty: string | null
  /** Yerel para biriminde */
  readonly minAmount: string | null
  readonly validFrom: string | null
  readonly validTo: string | null
  readonly stackable: boolean
}

export interface AgreementLine {
  readonly customerId: string
  readonly partnerGroupId: string | null
  readonly variantId: string
  /** Ürünün kategorisi ve üst kategorileri */
  readonly categoryIds: readonly string[]
  readonly qty: string
  /** İskonto öncesi satır tutarı, yerel para biriminde; kur yoksa undefined */
  readonly grossLocal: Money | undefined
  readonly date: string
}

const atLeast = (value: string, min: string) => Quantity.parse(value, 'q', 4).value >= Quantity.parse(min, 'q', 4).value

export function agreementApplies(a: AgreementRule, l: AgreementLine): boolean {
  if (a.customerScope === 'group' && a.partnerGroupId !== l.partnerGroupId) return false
  if (a.customerScope === 'customer' && a.customerId !== l.customerId) return false
  if (a.productScope === 'category' && !l.categoryIds.includes(a.categoryId ?? '')) return false
  if (a.productScope === 'product' && a.variantId !== l.variantId) return false
  if ((a.validFrom && l.date < a.validFrom) || (a.validTo && l.date > a.validTo)) return false
  if (a.minQty && !atLeast(l.qty, a.minQty)) return false
  if (a.minAmount && (!l.grossLocal || l.grossLocal.compare(Money.parse(a.minAmount, l.grossLocal.currency)) < 0)) return false
  return true
}

const rate = (percent: string): Ratio => parsePercent(percent) ?? ratio(0)
const higher = (a: Ratio, b: Ratio) => a.numerator * b.denominator > b.numerator * a.denominator

/**
 * Satıra uygulanacak anlaşmalar: birleşebilenlerin zinciri ile tek başına uygulanan en yüksek anlaşmadan müşteriye
 * daha çok indirim veren seçilir. Eşitlikte tek anlaşma kazanır. Anlaşma sayısı `levels` değerini aşarsa sonuncu
 * iskonto kalanların zinciridir.
 */
export function pickAgreements(
  matching: readonly AgreementRule[],
  levels: number
): { readonly codes: readonly string[]; readonly discounts: readonly string[] } | undefined {
  const byRate = [...matching].sort((a, b) => (higher(rate(a.percent), rate(b.percent)) ? -1 : higher(rate(b.percent), rate(a.percent)) ? 1 : a.code.localeCompare(b.code)))
  const single = byRate.find((a) => !a.stackable)
  const stack = byRate.filter((a) => a.stackable)
  const useStack = stack.length > 0 && (!single || higher(chainDiscount(stack.map((a) => rate(a.percent))), rate(single.percent)))
  const chosen = useStack ? stack : single ? [single] : []
  if (!chosen.length) return undefined
  const head = chosen.slice(0, levels - 1).map((a) => percentText(rate(a.percent)))
  const tail = chosen.slice(levels - 1).map((a) => rate(a.percent))
  return {
    codes: chosen.map((a) => a.code),
    discounts: [...head, ...(tail.length ? [percentText(chainDiscount(tail))] : [])],
  }
}

/** Kâr marjı: tutar ve satışa oranı (yüzde metni, 2 ondalık; satış sıfırsa boş). */
export function marginOf(revenue: Money, cost: Money): { readonly amount: Money; readonly percent: string } {
  const amount = revenue.subtract(cost)
  if (revenue.amount <= 0) return { amount, percent: '' }
  const text = percentText(ratio(Math.abs(amount.amount), revenue.amount))
  return { amount, percent: amount.isNegative() && text !== '0' ? `-${text}` : text }
}
