/** Seferin rotası: işlerin yükleme, ara durak ve teslim noktaları sırayla */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTripRoute, type TripRouteDto } from '../contracts/index.ts'
import { mapEmbed, mapLinks, tripRoute } from '../domain/route.ts'
import type { LogisticsDeps } from './deps.ts'
import { toOrder, type OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'

/** Anahtar verilmezse gömülü harita adresi boş kalır (şoför sayfası). */
export function routeOf(rows: readonly OrderRow[], mapKey = ''): TripRouteDto {
  const points = tripRoute(
    rows.map(toOrder).map((o) => ({
      number: o.number,
      load: { place: o.loadPlace, address: o.loadAddress, contact: o.loadContact, on: o.loadOn, time: o.loadTime },
      stops: o.stops,
      unload: { place: o.unloadPlace, address: o.unloadAddress, contact: [o.receiver, o.receiverPhone].filter(Boolean).join(', '), on: o.unloadOn, time: o.unloadTime },
    }))
  )
  return { points, mapUrls: mapLinks(points), embedUrl: mapEmbed(points, mapKey) }
}

export function routeQueryHandlers({ t }: LogisticsDeps) {
  const get: QueryHandlerRegistration<{ id: string }, TripRouteDto> = {
    query: GetTripRoute,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      if (!(await t.trips.findOne({ id }))) throw new NotFoundError(__('Sefer bulunamadı.'))
      const [orders, settings] = await Promise.all([t.orders.find({ trip_id: id }, { orderBy: [['load_on', 'asc'], ['number', 'asc']] }), loadSettings(t.settings)])
      return routeOf(orders, settings.mapKey)
    },
  }
  return [get]
}
