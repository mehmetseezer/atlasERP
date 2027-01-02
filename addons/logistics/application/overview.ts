/** Nakliye çalışma alanı: araç bekleyen, geciken ve faturalanacak işler, yoldaki seferler, süresi yaklaşan belgeler. */
import { localDate, sumDecimals, type QueryHandlerRegistration } from '@atlas/sdk'
import { DeliveryResultOptions, GetLogisticsOverview, type LogisticsOverviewDto, type OverviewRowDto } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import { documentLabel } from './document-owner.ts'
import { invoiceable } from './order-invoicing.ts'
import { podMissing } from './billing.ts'
import { loadSettings } from './settings.ts'
import { toOrder, type OrderRow } from './order.ts'
import type { TripRow } from './trip.ts'

const DAY = 86_400_000
const DOCUMENT_DAYS = 30

/** Eksik, hasarlı ya da kabul edilmeyen ilk teslimin yeri ve açıklaması; sorun yoksa boş */
function problemOf(o: OrderRow): string {
  const stop = toOrder(o).stops.find((s) => s.result && s.result !== 'ok')
  const found = stop ? { result: stop.result, place: stop.place, note: stop.note } : o.delivery_result && o.delivery_result !== 'ok' ? { result: o.delivery_result, place: o.unload_place, note: o.delivery_note } : undefined
  return found ? [`${DeliveryResultOptions.find((x) => x.value === found.result)!.label}, ${found.place}`, found.note].filter(Boolean).join(': ') : ''
}

export function overviewQueryHandlers(deps: LogisticsDeps) {
  const { t, s } = deps
  /** Yola çıkmış, U-ETDS numarası yazılmamış tehlikeli madde seferleri */
  async function unreported(trips: readonly TripRow[]): Promise<OverviewRowDto[]> {
    const missing = trips.filter((x) => (x.status === 'on_road' || x.status === 'completed') && !x.uetds_no)
    const hazardous = new Set((await t.orders.select({ where: { trip_id: { in: missing.map((x) => x.id) } } })).filter((o) => o.un_no).map((o) => o.trip_id))
    return missing.filter((x) => hazardous.has(x.id)).map((x) => ({ id: x.id, title: [x.number, x.plate].filter(Boolean).join(' · '), detail: '', date: x.departed_on }))
  }
  const overview: QueryHandlerRegistration<Record<string, never>, LogisticsOverviewDto> = {
    query: GetLogisticsOverview,
    access: { permission: 'logistics.workspace.read' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const [orders, trips, documents, claims] = await Promise.all([ctx.can('logistics.order.read'), ctx.can('logistics.trip.read'), ctx.can('logistics.document.read'), ctx.can('logistics.claim.read')])
      const openClaims = claims ? await t.claims.select({ where: { status: { in: ['open', 'accepted'] } }, orderBy: [['found_on', 'asc']] }) : []
      const names = new Map<string, string>()
      const orderRow = async (o: OrderRow, date: string | null): Promise<OverviewRowDto> => {
        if (!names.has(o.customer_id)) names.set(o.customer_id, await s.partnerName(o.customer_id))
        return { id: o.id, title: `${o.number} · ${o.load_place} - ${o.unload_place}`, detail: [names.get(o.customer_id), o.cargo].filter(Boolean).join(' · '), date }
      }
      const list = async (rows: readonly OrderRow[], date: (o: OrderRow) => string | null, note?: (o: OrderRow) => string) => Promise.all(rows.map(async (o) => { const row = await orderRow(o, date(o)); return note ? { ...row, detail: [note(o), row.detail].join(' · ') } : row }))
      const open = orders ? await t.orders.select({ where: { status: { in: ['requested', 'planned', 'in_transit', 'delivered'] } }, orderBy: [['load_on', 'asc']] }) : []
      // Teslim günü geçmiş ya da yükleme günü geldiği hâlde yüklenmemiş iş gecikmiştir.
      const isLate = (o: OrderRow) => (o.status === 'in_transit' && !!o.unload_on && o.unload_on < today) || ((o.status === 'requested' || o.status === 'planned') && o.load_on < today)
      const active = trips ? await t.trips.select({ where: { status: { in: ['planned', 'on_road', 'completed'] } }, orderBy: [['departs_on', 'asc']] }) : []
      const carriers = new Map((await t.carriers.find()).map((c) => [c.id, c.name]))
      const tripRow = (x: (typeof active)[number]): OverviewRowDto => ({ id: x.id, title: [x.number, x.plate].filter(Boolean).join(' · '), detail: carriers.get(x.carrier_id ?? '') ?? '', date: x.returns_on ?? x.departs_on })
      const limit = new Date(Date.parse(today) + DOCUMENT_DAYS * DAY).toISOString().slice(0, 10)
      const expiring = documents ? (await t.documents.find({ status: 'current' }, { orderBy: [['valid_to', 'asc']] })).filter((d) => d.valid_to && d.valid_to <= limit) : []
      const { requirePod } = await loadSettings(t.settings)
      return {
        waiting: orders ? await list(open.filter((o) => o.status === 'requested' && !o.has_legs), (o) => o.load_on) : null,
        late: orders ? await list(open.filter((o) => !o.has_legs && isLate(o)), (o) => (o.status === 'in_transit' ? o.unload_on : o.load_on)) : null,
        problems: orders ? await list(open.filter((o) => !o.has_legs && problemOf(o) !== ''), (o) => o.delivered_on ?? o.load_on, problemOf) : null,
        toInvoice: orders ? await list([...open, ...(await t.orders.find({ status: 'cancelled', parent_id: null }))].filter(invoiceable), (o) => o.delivered_on) : null,
        missingPod: orders && requirePod ? await list(open.filter(podMissing), (o) => o.delivered_on) : null,
        onRoad: trips ? active.filter((x) => x.status === 'on_road').map(tripRow) : null,
        toBill: trips ? active.filter((x) => x.status === 'completed' && x.source === 'carrier' && !x.bill_id).map(tripRow) : null,
        documents: documents ? await Promise.all(expiring.map(async (d) => {
              const { owner, type } = await documentLabel(deps, d)
              return { id: d.id, title: owner, detail: type, date: d.valid_to }
            })) : null,
        claims: claims ? openClaims.map((c) => ({ id: c.id, title: c.number, detail: c.description, date: c.found_on })) : null,
        uetds: trips ? await unreported(active) : null,
        profitThisMonth: trips ? sumDecimals(active.filter((x) => x.departs_on.slice(0, 7) === today.slice(0, 7)).map((x) => x.profit)) : null,
      }
    },
  }
  return [overview]
}
