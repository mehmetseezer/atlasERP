/** Kıdem, ihbar ve izin ücreti (Modül Kitapçığı payroll, iş kuralı 8). Saf TypeScript: I/O yok. */
import { DomainError, ratio, type Money, __ } from '@atlas/kernel'
import { addDays, addMonths, spanDays } from './calendar.ts'
import { Legal, max, min, monthlyTax, rate, ZERO, type Bracket, type ParameterCode } from './legal.ts'
import { contributionCodes, contributions, MONTH_DAYS, type SgkStatus } from './slip.ts'

const YEAR_DAYS = 365

/** İhbar süresi, hafta: ilk sınır "az", sonrakiler "kadar" anlamındadır (4857 md. 17). */
export function noticeWeeks(hiredOn: string, lastDay: string, steps: readonly Bracket[]): number {
  const end = addDays(lastDay, 1)
  const step = steps.find((s, i) => s.upTo === null || (i === 0 ? end < addMonths(hiredOn, Number(s.upTo)) : end <= addMonths(hiredOn, Number(s.upTo))))
  return Number(step!.value)
}

/** Tam yıl ve artan gün */
export function seniority(hiredOn: string, lastDay: string): { readonly years: number; readonly days: number; readonly totalDays: number } {
  const end = addDays(lastDay, 1)
  let years = 0
  while (addMonths(hiredOn, (years + 1) * 12) <= end) years++
  return { years, days: spanDays(addMonths(hiredOn, years * 12), lastDay), totalDays: spanDays(hiredOn, lastDay) }
}

export interface TerminationInput {
  readonly hiredOn: string
  readonly lastDay: string
  /** Çıplak brüt ücret, aylık */
  readonly wage: Money
  /** Süreklilik gösteren yan haklar, aylık brüt */
  readonly benefits: Money
  readonly severanceDue: boolean
  readonly noticeDue: boolean
  readonly unusedLeaveDays: string
  readonly status: SgkStatus
  /** Yılın önceki gelir vergisi matrahı */
  readonly priorTaxBase: Money
  /** Ayın prim tavanında kalan boşluk */
  readonly sgkRoom: Money
}
export interface TerminationResult {
  readonly seniorityDays: number
  readonly noticeWeeks: number
  readonly severance: Money
  readonly noticePay: Money
  readonly leavePay: Money
  /** İzin ücretinin prime esas kısmı ve payları */
  readonly sgkBase: Money
  readonly sgk: Money
  readonly sgkEmployer: Money
  readonly taxBase: Money
  readonly tax: Money
  readonly stamp: Money
  readonly net: Money
}

export function terminationParameters(x: Pick<TerminationInput, 'severanceDue' | 'unusedLeaveDays' | 'status'>): ParameterCode[] {
  return ['ihbar_sureleri', 'damga_orani', 'gv_dilimleri', ...(x.severanceDue ? (['kidem_tavani'] as const) : []), ...(Number(x.unusedLeaveDays) > 0 ? (['asgari_ucret_brut', 'sgk_tavan_katsayi', ...contributionCodes(x.status)] as const) : [])]
}

/** Her tam yıl için bir aylık, artan gün için oranında giydirilmiş ücret; tavanla sınırlı. */
export const severancePay = (legal: Legal, s: ReturnType<typeof seniority>, wage: Money): Money => min(wage, legal.money('kidem_tavani')).multiply(ratio(s.years * YEAR_DAYS + s.days, YEAR_DAYS))

/** Kıdemden yalnızca damga; ihbardan gelir ve damga; izin ücretinden SGK, gelir ve damga vergisi kesilir. */
export function calculateTermination(legal: Legal, x: TerminationInput): TerminationResult {
  if (x.lastDay < x.hiredOn) throw new DomainError(__('son çalışma günü işe girişten önce olamaz'))
  const s = seniority(x.hiredOn, x.lastDay)
  if (x.severanceDue && s.years < 1) throw new DomainError(__('kıdem tazminatı için en az bir yıl çalışma gerekir'))
  const full = x.wage.add(x.benefits)
  const severance = x.severanceDue ? severancePay(legal, s, full) : ZERO
  const weeks = noticeWeeks(x.hiredOn, x.lastDay, legal.brackets('ihbar_sureleri'))
  const noticePay = x.noticeDue ? full.multiply(ratio(weeks * 7, MONTH_DAYS)) : ZERO
  const leavePay = x.wage.multiply(rate(x.unusedLeaveDays, MONTH_DAYS))
  const sgkBase = min(leavePay, max(x.sgkRoom, ZERO))
  const c = sgkBase.isZero() ? null : contributions(legal, x.status)
  const sgk = c ? sgkBase.multiply(c.employee).add(sgkBase.multiply(c.unemploymentEmployee)) : ZERO
  const sgkEmployer = c ? sgkBase.multiply(c.employer).add(sgkBase.multiply(c.unemploymentEmployer)) : ZERO
  const taxBase = noticePay.add(leavePay).subtract(sgk)
  const tax = monthlyTax(x.priorTaxBase, taxBase, legal.brackets('gv_dilimleri'))
  const stampRate = rate(legal.text('damga_orani'), 1000)
  const stamp = severance.multiply(stampRate).add(noticePay.multiply(stampRate)).add(leavePay.multiply(stampRate))
  return { seniorityDays: s.totalDays, noticeWeeks: weeks, severance, noticePay, leavePay, sgkBase, sgk, sgkEmployer, taxBase, tax, stamp, net: severance.add(noticePay).add(leavePay).subtract(sgk).subtract(tax).subtract(stamp) }
}
