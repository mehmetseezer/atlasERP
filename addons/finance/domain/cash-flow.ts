/** Nakit akış dönemleri ve yürüyen bakiye. Saf TypeScript: I/O yok. */
import { Money } from '@atlas/kernel'

export const FLOW_KINDS = ['receivables', 'instruments_in', 'payables', 'instruments_out', 'requests', 'planned'] as const
export type FlowKind = (typeof FLOW_KINDS)[number]
const INFLOWS: readonly FlowKind[] = ['receivables', 'instruments_in']
export const isInflow = (kind: FlowKind) => INFLOWS.includes(kind)

export interface FlowItem {
  readonly kind: FlowKind
  readonly dueDate: string
  /** Kendi yönünde pozitif; iade faturası negatiftir */
  readonly amount: Money
}
export interface FlowPeriod {
  readonly from: string
  readonly to: string
  readonly amounts: Readonly<Record<FlowKind, Money>>
  readonly net: Money
  /** Dönem sonu tahmini bakiye */
  readonly closing: Money
}

const iso = (time: number) => new Date(time).toISOString().slice(0, 10)
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)
const DAY = 86_400_000

/** Bugünden başlayan dönemler: haftalar pazar, aylar ayın son günü biter; ilki kısa olabilir. */
export function flowPeriods(start: string, unit: 'week' | 'month', count: number): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = []
  let from = start
  for (let i = 0; i < count; i++) {
    const day = new Date(time(from))
    const to =
      unit === 'week' ? iso(time(from) + ((7 - day.getUTCDay()) % 7) * DAY) : iso(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0))
    out.push({ from, to })
    from = iso(time(to) + DAY)
  }
  return out
}

const empty = (currency: string) => Object.fromEntries(FLOW_KINDS.map((k) => [k, Money.zero(currency)])) as Record<FlowKind, Money>
const netOf = (amounts: Record<FlowKind, Money>, currency: string) =>
  FLOW_KINDS.reduce((s, k) => (isInflow(k) ? s.add(amounts[k]) : s.subtract(amounts[k])), Money.zero(currency))

/** Vadesi geçmiş kalemler ayrı toplanır; `withOverdue` ise ilk döneme de girer. Son dönemden sonrası `later`. */
export function cashFlow(
  opening: Money,
  periods: ReadonlyArray<{ from: string; to: string }>,
  items: readonly FlowItem[],
  withOverdue: boolean
): { periods: FlowPeriod[]; overdue: Record<FlowKind, Money>; later: Record<FlowKind, Money> } {
  const { currency } = opening
  const sums = periods.map(() => empty(currency))
  const [overdue, later] = [empty(currency), empty(currency)]
  const add = (to: Record<FlowKind, Money>, i: FlowItem) => {
    to[i.kind] = to[i.kind].add(i.amount)
  }
  for (const i of items) {
    if (i.dueDate < periods[0]!.from) {
      add(overdue, i)
      if (withOverdue) add(sums[0]!, i)
      continue
    }
    const at = periods.findIndex((p) => i.dueDate <= p.to)
    add(at < 0 ? later : sums[at]!, i)
  }
  let closing = opening
  return {
    overdue,
    later,
    periods: periods.map((p, n) => {
      const net = netOf(sums[n]!, currency)
      closing = closing.add(net)
      return { ...p, amounts: sums[n]!, net, closing }
    }),
  }
}
