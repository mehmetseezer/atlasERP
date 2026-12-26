/**
 * Amortisman planı (Modül Kitapçığı assets, iş kuralları 1 ve 2). Saf TypeScript: I/O yok, hesap kuruş üzerindedir.
 *
 * Yıl içinde kullanıma alınan kıymette o yılın amortismanı tamdır (kıst amortisman v1.1): yılbaşından kullanıma
 * alma ayına kadar biriken aylar ilk döneme yazılır, sonraki aylar eşit gider. Binek otomobilin kıst zorunluluğu
 * `prorataBlocker` ile korunur.
 */
import { DomainError, Money, ratio, type Ratio } from '@atlas/kernel'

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
  if (lifeMonths < 1) throw new DomainError('Faydalı ömür en az bir ay olmalı.')
  if (method === 'declining' && lifeMonths % 12) throw new DomainError('Azalan bakiyeler yönteminde faydalı ömür tam yıl olmalı (12 ayın katı).')
  const origin = indexOf(`${start.slice(0, 4)}-01`)
  // Kesinleşmiş ayların sonu: plan bir sonraki aydan başlar.
  const last = posted.at(-1)
  const elapsed = last ? indexOf(last.period) - origin + 1 : 0
  let accumulated = posted.reduce((sum, l) => sum.add(l.amount), Money.zero(CURRENCY))
  const left = base.subtract(accumulated)
  if (left.isNegative()) throw new DomainError('Hurda değeri, kesinleşmiş amortismandan sonra kalan değerden büyük olamaz.')
  if (left.isZero()) return []
  if (elapsed >= lifeMonths) throw new DomainError(`Faydalı ömür, amortismanı kesinleşmiş ${elapsed} aydan uzun olmalı.`)

  const months: Money[] = []
  if (method === 'straight') months.push(...spread(left, lifeMonths - elapsed))
  else {
    const rate = decliningRate(lifeMonths, input.maxRate)
    let taken = accumulated
    for (let year = Math.floor(elapsed / 12); year < lifeMonths / 12; year++) {
      const from = Math.max(elapsed - year * 12, 0)
      const inYear = posted
        .filter((l) => Math.floor((indexOf(l.period) - origin) / 12) === year)
        .reduce((sum, l) => sum.add(l.amount), Money.zero(CURRENCY))
      // Oran yıl başındaki net değere uygulanır; son yılda kalanın tamamı ayrılır.
      const rest = base.subtract(taken)
      const target = year === lifeMonths / 12 - 1 ? rest : rest.add(inYear).multiply(rate).subtract(inYear)
      const amount = target.isNegative() ? Money.zero(CURRENCY) : target
      months.push(...spread(amount, 12 - from))
      taken = taken.add(amount)
    }
  }

  const first = last ? elapsed : indexOf(start) - origin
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

/**
 * Binek otomobilde ilk yıl ay kıstelyevmi zorunludur (VUK 320). Kıst hesabı v1.1'de geleceği için yıl içinde
 * kullanıma alınan otomobile tam yıl amortismanı yazılmaz; kart kullanıma alınmaz. Ocak ayında kıst ile tam yıl aynıdır.
 */
export function prorataBlocker(isPassengerCar: boolean, inServiceDate: string): string | undefined {
  if (!isPassengerCar || inServiceDate.slice(5, 7) === '01') return undefined
  return 'Yıl içinde kullanıma alınan binek otomobilde kıst amortisman zorunludur; bu hesap henüz desteklenmiyor. Kart taslakta kalabilir.'
}
