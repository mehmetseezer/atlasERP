/** Taşıma işinden sefer açma; araç atama ve kabul edilen teklif kullanır. */
import type { HandlerContext } from '@atlas/sdk'
import type { TripInput } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import type { OrderRow } from './order.ts'
import { openTrip, type TripRow } from './trip.ts'
import { tripRules } from './trip-rules.ts'

/** İşin gününde çıkan yeni sefer. */
export const openTripFor = (deps: LogisticsDeps, ctx: HandlerContext, order: OrderRow, input: Omit<TripInput, 'departsOn' | 'managerId'>): Promise<TripRow> =>
  openTrip(deps.t.trips, deps.t.tripLines, deps.tripRefs, tripRules(deps), { ...input, departsOn: order.load_on, ...(order.unload_on && order.unload_on >= order.load_on ? { returnsOn: order.unload_on } : {}), managerId: order.owner_id, lines: [] }, ctx)
