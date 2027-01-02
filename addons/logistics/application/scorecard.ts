/** Nakliyeci karnesi: sefer, zamanında teslim, sorunlu teslim, hasar ve navlun. */
import { InputReader, sumDecimals, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCarrierScores, type CarrierScoreDto } from '../contracts/index.ts'
import { score } from '../domain/scorecard.ts'
import type { LogisticsDeps } from './deps.ts'
import { stopsOf } from './leg-rules.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function carrierScores({ t }: LogisticsDeps, period: { from?: string; to?: string } = {}): Promise<CarrierScoreDto[]> {
  const [carriers, trips, orders, claims] = await Promise.all([t.carriers.find(), t.trips.select({ where: { source: 'carrier', status: { in: ['on_road', 'completed'] } } }), t.orders.select({ where: { status: { in: ['delivered', 'invoiced'] } } }), t.claims.find()])
  const counted = trips.filter((x) => x.departs_on >= (period.from ?? '') && x.departs_on <= (period.to ?? '9999-12-31'))
  return carriers.flatMap((c) => {
    const own = counted.filter((x) => x.carrier_id === c.id)
    if (!own.length) return []
    const ids = new Set(own.map((x) => x.id))
    const delivered = orders.filter((o) => o.trip_id && ids.has(o.trip_id) && o.delivered_on)
    const jobs = new Set(delivered.map((o) => o.id))
    return [{
      carrierId: c.id,
      name: c.name,
      trips: own.length,
      ...score(delivered.map((o) => ({ unloadOn: o.unload_on, deliveredOn: o.delivered_on!, problem: (!!o.delivery_result && o.delivery_result !== 'ok') || stopsOf(o).some((s) => s.result && s.result !== 'ok') }))),
      claims: claims.filter((x) => jobs.has(x.order_id) && x.status !== 'rejected').length,
      freight: sumDecimals(own.map((x) => x.billed_amount ?? sumDecimals([x.purchase_amount, x.carrier_extra]))),
      lastTripOn: own.reduce((last, x) => (x.departs_on > last ? x.departs_on : last), ''),
    }]
  }).sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name, 'tr'))
}

export function scorecardQueryHandlers(deps: LogisticsDeps) {
  const list: QueryHandlerRegistration<{ from?: string; to?: string }, readonly CarrierScoreDto[]> = {
    query: ListCarrierScores,
    access: { permission: 'logistics.carrier.read' },
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { max: 10, pattern: DATE })
      const to = r.text('to', { max: 10, pattern: DATE })
      r.done()
      return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
    },
    handle: (period) => carrierScores(deps, period),
  }
  return [list]
}
