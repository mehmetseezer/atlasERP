/** Ayın işinin saf kuralları (ADR-0085): sürekli kalem tutarı, zam, geçen ayla karşılaştırma, bildirim günleri. */
import { ratio, type Money } from '@atlas/kernel'
import { addDays, addMonths, monthEnd, monthStart } from './calendar.ts'
import { max, rate, tl, ZERO } from './legal.ts'
import { MONTH_DAYS } from './slip.ts'

export type Basis = 'fixed' | 'days' | 'worked'
/** Sürekli kalemin aydaki tutarı; ücret günü olmayan ayda ödenmez ve kesilmez. */
export function recurringAmount(amount: string, basis: Basis, days: { readonly sgk: number; readonly worked: number }): Money {
  if (days.sgk <= 0) return ZERO
  const full = tl(amount)
  return basis === 'fixed' ? full : basis === 'worked' ? full.multiply(days.worked) : full.multiply(ratio(days.sgk, MONTH_DAYS))
}
export const runsIn = (x: { readonly from_month: string; readonly to_month: string | null }, month: string): boolean => x.from_month <= month && (!x.to_month || x.to_month >= month)
export const nextMonth = (month: string): string => addMonths(monthStart(month), 1).slice(0, 7)
export const previousMonth = (month: string): string => addMonths(monthStart(month), -1).slice(0, 7)

/** Muhtasar ve prim hizmet beyannamesinin ve primin son günü; hafta sonu ve tatil kaydırması yapılmamıştır. */
export const declarationDay = (month: string): string => `${nextMonth(month)}-26`
export const premiumDay = (month: string): string => monthEnd(nextMonth(month))

export interface RaiseRule {
  readonly method: 'percent' | 'amount'
  readonly value: string
  readonly roundTo: number
}
/** Yeni ücret; `roundTo` liranın katına yukarı yuvarlanır. Asgari tutar yuvarlamadan önce uygulanır. */
export function raisedWage(current: Money, rule: RaiseRule, floor: Money | undefined): Money {
  const raised = rule.method === 'percent' ? current.add(current.multiply(rate(rule.value, 100))) : current.add(tl(rule.value))
  const due = floor ? max(raised, floor) : raised
  if (!rule.roundTo) return due
  const step = rule.roundTo * 100
  return tl('0.01').multiply(Math.ceil(due.amount / step) * step)
}

/** İki ayın karşılaştırılan bilgisi */
export interface ReviewSlip {
  readonly payable: Money
  readonly days: number
  readonly startedOn: string | null
  readonly endedOn: string | null
  readonly taxBase: Money
  /** İstisna düşülmeden hesaplanan gelir vergisi */
  readonly tax: Money
  readonly lines: ReadonlyArray<{ readonly kind: 'earning' | 'deduction'; readonly code: string; readonly name: string; readonly amount: Money }>
}
export type Change =
  | { readonly kind: 'started' | 'ended' | 'absent' | 'tax-up' | 'tax-down' | 'wage' }
  | { readonly kind: 'days'; readonly from: number; readonly to: number }
  | { readonly kind: 'line'; readonly name: string; readonly deduction: boolean; readonly from: Money; readonly to: Money }

const WAGE = 'UCRET'
/** Aynı türün kalemleri birlikte sayılır; icra ve avans dosya dosya değil toplamıyla karşılaştırılır. */
function totals(slip: ReviewSlip) {
  const out = new Map<string, { name: string; deduction: boolean; amount: Money }>()
  for (const l of slip.lines) {
    if (l.code === WAGE) continue
    const key = `${l.kind}:${l.code}`
    out.set(key, { name: out.get(key)?.name ?? l.name, deduction: l.kind === 'deduction', amount: (out.get(key)?.amount ?? ZERO).add(l.amount) })
  }
  return out
}
const wageOf = (slip: ReviewSlip): Money => slip.lines.filter((l) => l.code === WAGE).reduce((a, l) => a.add(l.amount), ZERO)
/** Matrahın yüzde kaçı vergi: puanın onda biri kadar oynama dilim değişikliği sayılmaz */
const taxShare = (s: ReviewSlip) => (s.taxBase.isZero() ? 0 : s.tax.amount / s.taxBase.amount)
const SHARE_STEP = 0.005

export function changesBetween(previous: ReviewSlip | undefined, current: ReviewSlip | undefined): Change[] {
  if (!current) return [{ kind: previous?.endedOn ? 'ended' : 'absent' }]
  if (!previous) return [{ kind: 'started' }]
  const out: Change[] = []
  if (current.endedOn) out.push({ kind: 'ended' })
  if (previous.days !== current.days) out.push({ kind: 'days', from: previous.days, to: current.days })
  // Günlük ücret, kuruş yuvarlaması kadar oynayabilir.
  if (previous.days && current.days && Math.abs(wageOf(previous).amount * current.days - wageOf(current).amount * previous.days) > MONTH_DAYS * MONTH_DAYS) out.push({ kind: 'wage' })
  const [before, after] = [totals(previous), totals(current)]
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [a, b] = [before.get(key), after.get(key)]
    if ((a?.amount ?? ZERO).equals(b?.amount ?? ZERO)) continue
    out.push({ kind: 'line', name: (b ?? a)!.name, deduction: (b ?? a)!.deduction, from: a?.amount ?? ZERO, to: b?.amount ?? ZERO })
  }
  const shift = taxShare(current) - taxShare(previous)
  if (Math.abs(shift) > SHARE_STEP) out.push({ kind: shift > 0 ? 'tax-up' : 'tax-down' })
  return out
}
/** Ödenecek tutar yüzde 10'dan çok oynadıysa belirgindir. */
export const isNotable = (previous: Money, current: Money): boolean => Math.abs(current.amount - previous.amount) * 10 > Math.max(previous.amount, 1)

/** Maaş gününden önceki hatırlatma günleri */
export const daysBefore = (date: string, days: number): string => addDays(date, -days)
