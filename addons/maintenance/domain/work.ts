/** Bakım iş emrinin kontrol, süre ve maliyet hesabı. */
import { divRound, format, parse, QTY, VALUE } from './decimal.ts'

export type CheckKind = 'yes_no' | 'measure' | 'note'
export interface Check {
  readonly kind: CheckKind
  readonly mandatory: boolean
  readonly minValue: string | null
  readonly maxValue: string | null
  readonly answer: string
}
/** `open` cevaplanmadı, `failed` uygun değil ya da ölçüm sınır dışı */
export type CheckResult = 'open' | 'ok' | 'failed'

export function checkResult(c: Omit<Check, 'mandatory'>): CheckResult {
  if (!c.answer) return 'open'
  if (c.kind === 'yes_no') return c.answer === 'yes' ? 'ok' : 'failed'
  if (c.kind === 'note') return 'ok'
  const value = parse(c.answer, QTY)
  const low = c.minValue !== null && value < parse(c.minValue, QTY)
  const high = c.maxValue !== null && value > parse(c.maxValue, QTY)
  return low || high ? 'failed' : 'ok'
}

/** Zorunlu olup cevaplanmamış madde sayısı; sıfır değilse iş emri tamamlanamaz (kural 7). */
export const unanswered = (checks: readonly Check[]): number => checks.filter((c) => c.mandatory && !c.answer).length

/** İki an arasındaki dakika; başlanan dakika tam sayılmaz. */
export const minutesBetween = (from: string, to: string): number => Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60_000))

/** Dakika × saat ücreti */
export const laborCost = (minutes: number, hourly: string): string =>
  format(divRound(BigInt(minutes) * parse(hourly, QTY), 60n * 10n ** BigInt(QTY - VALUE)), VALUE, true)

/** Miktar × birim maliyet */
export const lineCost = (qty: string, unitCost: string): string =>
  format(divRound(parse(qty, QTY) * parse(unitCost, QTY), 10n ** BigInt(2 * QTY - VALUE)), VALUE, true)

/** İade edilen miktarın maliyetteki payı; son iadede kalanın tamamı */
export function returnedValue(value: string, issued: string, qty: string): string {
  const [v, all, part] = [parse(value, VALUE), parse(issued, QTY), parse(qty, QTY)]
  return format(part >= all ? v : divRound(v * part, all), VALUE, true)
}

/** Tutar / miktar, ölçek 4 */
export const unitCostOf = (value: string, qty: string): string =>
  format(divRound(parse(value, VALUE) * 10n ** BigInt(2 * QTY - VALUE), parse(qty, QTY)), QTY)
