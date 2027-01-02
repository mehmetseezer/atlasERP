/** Ay kapanışının kaynakları (Mimari Kitapçık 4.4: yalnızca adapters/ içinden): finance, payroll, assets ve hr. */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListDepreciationRuns } from '@atlas/addon-assets/contracts'
import { GetControlBalances, GetMonthEndStatus } from '@atlas/addon-finance/contracts'
import { GetWorkCalendar } from '@atlas/addon-hr/contracts'
import { ListPeriods } from '@atlas/addon-payroll/contracts'
import type { CloseSources, MonthlyRunState } from '../../application/ports/close-sources.ts'

/** Başka modülü görme izni olmayan kullanıcıda adım gizlenir, sayfa açılır. */
async function allowed<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof AuthorizationError) return null
    throw error
  }
}
const stateOf = (runs: ReadonlyArray<{ readonly month: string; readonly status: string }>, month: string): MonthlyRunState | null => {
  if (!runs.length) return null
  const own = runs.filter((r) => r.month === month)
  return !own.length ? 'none' : own.every((r) => r.status === 'posted') ? 'posted' : 'open'
}

export const closeSources = (bus: () => QueryBus, available: (module: string) => boolean): CloseSources => ({
  finance: (from, to) => allowed(() => bus().ask(GetMonthEndStatus, { from, to })),
  balances: (date) => allowed(() => bus().ask(GetControlBalances, { date })),
  payroll: async (month) => (available('payroll') ? allowed(async () => stateOf(await bus().ask(ListPeriods, {}), month)) : null),
  depreciation: async (month) =>
    available('assets') ? allowed(async () => stateOf((await bus().ask(ListDepreciationRuns, {})).map((r) => ({ month: r.period, status: r.status })), month)) : null,
  async workdays(from, to) {
    if (!available('hr')) return new Map()
    return new Map((await bus().ask(GetWorkCalendar, { from, to })).map((d) => [d.date, d.work]))
  },
})
