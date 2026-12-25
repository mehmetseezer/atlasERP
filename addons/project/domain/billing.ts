/**
 * Zaman ve malzeme faturası ile bütçe hesabı (Modül Kitapçığı project, kural 3 ve 6). Satır tutarı faturanın
 * kuralıyla hesaplanır: süre × saat ücreti, kuruşa yuvarlanır.
 */
import { computeLine, Money, ratio, UnitPrice, type Quantity } from '@atlas/kernel'
import { sumHours } from './time.ts'

export interface TimeEntry {
  readonly id: string
  readonly userId: string
  readonly taskId: string | null
  readonly workDate: string
  readonly hours: string
  readonly rate: string
}
export interface TimeLine {
  /** Satırdaki ilk zaman kaydı; faturadaki kaynak satırı */
  readonly id: string
  readonly userId: string
  readonly taskId: string | null
  readonly rate: string
  readonly hours: Quantity
  readonly from: string
  readonly to: string
  readonly amount: Money
}

/** Aynı kişi, görev ve ücretteki kayıtlar tek fatura satırıdır. */
export function timeLines(entries: readonly TimeEntry[], currency: string): TimeLine[] {
  const groups = Map.groupBy(entries, (e) => [e.taskId ?? '', e.userId, UnitPrice.parse(e.rate, currency).value].join('|'))
  return [...groups.values()].map((list) => {
    const first = list[0]!
    const dates = list.map((e) => e.workDate).sort()
    const hours = sumHours(list.map((e) => e.hours))
    return {
      id: first.id,
      userId: first.userId,
      taskId: first.taskId,
      rate: first.rate,
      hours,
      from: dates[0]!,
      to: dates.at(-1)!,
      amount: amountOf(hours, first.rate, currency),
    }
  })
}

export const amountOf = (hours: Quantity, rate: string, currency: string): Money =>
  computeLine({ quantity: hours, unitPrice: UnitPrice.parse(rate, currency), taxRate: ratio(0) }).net

export const sumMoney = (values: readonly Money[], currency: string): Money => values.reduce((total, v) => total.add(v), Money.zero(currency))

/** Kullanılan yüzde, aşağı yuvarlanır; bütçe verilmemişse null. */
export function usedPercent(used: number, budget: number): number | null {
  return budget > 0 ? Number((BigInt(used) * 100n) / BigInt(budget)) : null
}
