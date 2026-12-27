/**
 * Amortisman planı (Modül Kitapçığı assets, iş kuralları 1 ve 2). Saf TypeScript: I/O yok, hesap kuruş üzerindedir.
 *
 * Yıl içinde kullanıma alınan kıymette o yılın amortismanı tamdır: yılbaşından kullanıma alma ayına kadar biriken
 * aylar ilk döneme yazılır, sonraki aylar eşit gider. Kıst amortismanda (iş kuralı 3, VUK 320) bu aylar yazılmaz,
 * tutarları ömrün son yılına eklenir. Değer artışı ve yeniden değerleme kalan ömre yayılır (iş kuralı 5).
 */
import { DomainError, Money, ratio, type Ratio, __ } from '@atlas/kernel'

export type DepreciationMethod = 'straight' | 'declining'
export const CURRENCY = 'TRY'

export interface PlannedLine {
  /** YYYY-AA */
  readonly period: string
  readonly amount: Money
  readonly accumulated: Money
  readonly bookValue: Money
}

export interface PlanInput {
  readonly cost: Money
  readonly salvage: Money
  readonly method: DepreciationMethod
  readonly lifeMonths: number
  /** Azalan bakiyeler oranının yasal üst sınırı (yüzde, en çok iki ondalık): "50" */
  readonly maxRate: string
  /** Kullanıma alma dönemi YYYY-AA */
  readonly start: string
  /** Kıst amortisman: kullanıma almadan önceki ayların payı son yıla kalır */
  readonly prorata?: boolean
  /** Son yıla kalan payın hesaplandığı tutar; değer artışı içermez. Verilmezse bugünkü bedel. */
  readonly prorataBase?: Money
  /** Yeniden değerlemede birikmiş amortismana eklenen fark */
  readonly accumulatedAdjustment?: Money
  /** Kesinleşmiş aylardan sonra plan bu dönemden önce başlamaz (ömrü bitmiş kıymete değer artışı) */
  readonly notBefore?: string
  /** Kesinleşmiş satırlar, dönem sırasıyla; değişmez, plan bunların ardından gelir */
  readonly posted: ReadonlyArray<{ readonly period: string; readonly amount: Money }>
}

export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
export const periodOf = (date: string) => date.slice(0, 7)
/** Dönemin son günü */
export const periodEnd = (period: string) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 0)).toISOString().slice(0, 10)
const indexOf = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1
const periodAt = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
/** İki dönem ve arasındaki aylar */
export function periodsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let i = indexOf(from); i <= indexOf(to); i++) out.push(periodAt(i))
  return out
}

/** Normal oranın iki katı, üst sınırı aşmaz: 60 ay → 24/60. */
export function decliningRate(lifeMonths: number, maxRate: string): Ratio {
  const cap = Money.parse(maxRate, CURRENCY).amount
  return 24 * 10_000 > cap * lifeMonths ? ratio(cap, 10_000) : ratio(24, lifeMonths)
}

/** Kesinleşmemiş dönemlerin planı. Amortismanı bitmiş kıymette boş döner. */
export function planDepreciation(input: PlanInput): PlannedLine[] {
  const { cost, salvage, method, lifeMonths, start, posted } = input
  const base = cost.subtract(salvage)
  if (lifeMonths < 1) throw new DomainError(__('Faydalı ömür en az bir ay olmalı.'))
  if (method === 'declining' && lifeMonths % 12) throw new DomainError(__('Azalan bakiyeler yönteminde faydalı ömür tam yıl olmalı (12 ayın katı).'))
  const origin = indexOf(`${start.slice(0, 4)}-01`)
  const startMonth = indexOf(start) - origin
  const last = posted.at(-1)
  const skipped = input.prorata ? startMonth : 0
  // Kesinleşmiş ayların sonu: plan bir sonraki aydan başlar.
  const elapsed = last ? Math.max(indexOf(last.period) - origin + 1, input.notBefore ? indexOf(input.notBefore) - origin : 0) : skipped
  let accumulated = posted.reduce((sum, l) => sum.add(l.amount), input.accumulatedAdjustment ?? Money.zero(CURRENCY))
  const left = base.subtract(accumulated)
  if (left.isNegative()) throw new DomainError(__('Hurda değeri, kesinleşmiş amortismandan sonra kalan değerden büyük olamaz.'))
  if (left.isZero()) return []
  if (last && elapsed >= lifeMonths) throw new DomainError(__('Faydalı ömür, amortismanı kesinleşmiş {elapsed} aydan uzun olmalı.', { elapsed }))

  const lastYear = Math.floor((lifeMonths - 1) / 12)
  const rate = method === 'declining' ? decliningRate(lifeMonths, input.maxRate) : ratio(12, lifeMonths)
  // Ömrü bir yılı aşmayan kıymette son yıl ilk yıldır; ertelenecek pay kalmaz.
  const share = lastYear > 0 ? (input.prorataBase ?? base).multiply(rate).multiply(ratio(skipped, 12)) : Money.zero(CURRENCY)
  const reserve = share.compare(left) > 0 ? left : share

  const months: Money[] = []
  if (elapsed >= lifeMonths) months.push(left)
  else if (method === 'straight') {
    // Son yıldan önceki aylar normal payını alır, son yıl kalanın tamamını.
    const head = Math.max(lastYear * 12 - elapsed, 0)
    const early = reserve.isZero() ? Money.zero(CURRENCY) : left.subtract(reserve).multiply(ratio(head, lifeMonths - elapsed))
    if (reserve.isZero() || !head) months.push(...spread(left, lifeMonths - elapsed))
    else months.push(...spread(early, head), ...spread(left.subtract(early), lifeMonths - lastYear * 12))
  } else {
    let taken = accumulated
    for (let year = Math.floor(elapsed / 12); year <= lastYear; year++) {
      const from = Math.max(elapsed - year * 12, 0)
      const inYear = posted
        .filter((l) => Math.floor((indexOf(l.period) - origin) / 12) === year)
        .reduce((sum, l) => sum.add(l.amount), Money.zero(CURRENCY))
      // Oran yıl başındaki net değere uygulanır; ertelenen pay ilk yıldan sonra ayrılmış sayılır, son yılda eklenir.
      const rest = base.subtract(taken)
      const before = year === 0 ? inYear : inYear.subtract(reserve)
      const target =
        year === lastYear ? rest : rest.add(before).multiply(rate).subtract(inYear).subtract(year === 0 ? reserve : Money.zero(CURRENCY))
      const amount = target.isNegative() ? Money.zero(CURRENCY) : target
      months.push(...spread(amount, 12 - from))
      taken = taken.add(amount)
    }
  }

  const first = last ? elapsed : startMonth
  const lines: PlannedLine[] = []
  let carried = Money.zero(CURRENCY)
  for (const [i, amount] of months.entries()) {
    carried = carried.add(amount)
    // Ömrü kullanıma alma ayından önce dolan kıymetin tamamı ilk döneme yazılır.
    if (elapsed + i < first && i < months.length - 1) continue
    accumulated = accumulated.add(carried)
    if (!carried.isZero())
      lines.push({ period: periodAt(origin + Math.max(elapsed + i, first)), amount: carried, accumulated, bookValue: cost.subtract(accumulated) })
    carried = Money.zero(CURRENCY)
  }
  return lines
}

/** Tutarı aylara böler: her ayın sonundaki birikmiş tutar kuruşa yuvarlanır, toplam tam tutar. */
function spread(total: Money, months: number): Money[] {
  let before = Money.zero(CURRENCY)
  return Array.from({ length: months }, (_, i) => {
    const upTo = total.multiply(ratio(i + 1, months))
    const amount = upTo.subtract(before)
    before = upTo
    return amount
  })
}

/** Yüzde oranını (en çok dört ondalık) tutara uygular: 27,83 → tutarın %27,83'ü, kuruşa yuvarlanır. */
export function percentOf(amount: Money, percent: string): Money {
  const [whole = '0', fraction = ''] = percent.split('.')
  return amount.multiply(ratio(Number(whole + fraction.padEnd(4, '0')), 1_000_000))
}

/** Kullanıma alma yılının ocağından bu döneme kadar geçen ay */
export const monthsSince = (start: string, period: string) => indexOf(period) - indexOf(`${start.slice(0, 4)}-01`)
