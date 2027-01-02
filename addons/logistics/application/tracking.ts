/** Müşteri takip bağlantısı (ADR-0079): oturumsuz sayfada yalnızca o işin güzergâhı ve durumu görünür. */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { CloseOrderTracking, GetTrackingPage, OpenOrderTracking, type OrderDto, type OrderStatus, type TrackingPageDto } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import { assertWholeJob, stopsOf } from './leg-rules.ts'
import { toOrder, type OrderRow } from './order.ts'
import { positionOf } from './position.ts'

const ORDER = 'logistics.order'
const DAY = 86_400_000
/** Teslimden sonra sayfanın açık kaldığı gün */
const OPEN_DAYS = 30

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

const finished = (o: Pick<OrderRow, 'status'>) => o.status === 'delivered' || o.status === 'invoiced'
const expired = (o: OrderRow, today: string) => o.status === 'cancelled' || (finished(o) && !!o.delivered_on && (Date.parse(today) - Date.parse(o.delivered_on)) / DAY > OPEN_DAYS)

/** Yükleme, duraklar ve teslim; ayaklı işte ayaklar peş peşe. Dönüş ayağı müşteriye gösterilmez. */
function pointsOf(order: OrderRow, legs: readonly OrderRow[]): TrackingPageDto['points'] {
  const parts = order.has_legs ? legs.filter((l) => l.leg_kind !== 'return') : [order]
  const points = parts.flatMap((o) => [
    { kind: 'load' as const, place: o.load_place, doneOn: o.status === 'in_transit' || finished(o) ? '' : null, to: '' },
    ...stopsOf(o).map((s) => ({ kind: s.kind, place: s.place, doneOn: s.result ? (s.doneOn ?? '') : null, to: s.deliveredTo ?? '' })),
    { kind: 'unload' as const, place: o.unload_place, doneOn: finished(o) ? (o.delivered_on ?? '') : null, to: finished(o) ? o.delivered_to : '' },
  ])
  // Yük ikiye bölündüyse iki ayağın yükleme yeri aynıdır; yinelenen nokta bir kez yazılır.
  return points.filter((p, i) => points.findIndex((q) => q.kind === p.kind && q.place === p.place && (q.doneOn === null) === (p.doneOn === null)) === i)
}

export function trackingCommandHandlers({ t }: LogisticsDeps) {
  const handler = (command: typeof OpenOrderTracking, change: (order: OrderRow, ctx: HandlerContext) => Promise<string>): CommandHandlerRegistration<{ id: string }, OrderDto> => ({
    command,
    access: { permission: 'logistics.order.update' },
    validate: readId,
    async handle({ id }, ctx) {
      const order = await t.orders.lockForUpdate({ id })
      if (!order) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      const patch = { tracking_token: await change(order, ctx), updated_at: ctx.now().toISOString() }
      const version = await t.orders.updateVersioned({ id }, order.version, patch)
      ctx.audit.resource(ORDER, id)
      return toOrder({ ...order, ...patch, version })
    },
  })
  return [
    handler(OpenOrderTracking, async (order, ctx) => {
      assertWholeJob(order)
      if (expired(order, localDate(ctx.now()))) throw new ConflictError(__('İptal edilen ya da teslimi üzerinden 30 gün geçen işin takip bağlantısı açılmaz.'))
      return ctx.publicLinks.issue(ORDER, order.id)
    }),
    handler(CloseOrderTracking, async (order, ctx) => {
      await ctx.publicLinks.revoke(ORDER, order.id)
      return ''
    }),
  ]
}

export function trackingQueryHandlers({ t }: LogisticsDeps) {
  const page: QueryHandlerRegistration<{ id: string }, TrackingPageDto> = {
    query: GetTrackingPage,
    access: { permission: 'logistics.order.read' },
    validate: readId,
    async handle({ id }, ctx) {
      const order = await t.orders.findOne({ id })
      if (!order || expired(order, localDate(ctx.now()))) throw new NotFoundError(__('Sayfa bulunamadı.'))
      const legs = order.has_legs ? await t.orders.find({ parent_id: id }, { orderBy: [['leg_no', 'asc']] }) : []
      // Araç ve konum yalnızca müşterinin yükü araçtayken görünür.
      const moving = (order.has_legs ? legs : [order]).filter((o) => o.status === 'in_transit' && o.leg_kind !== 'return')
      const trips = (await Promise.all([...new Set(moving.flatMap((o) => o.trip_id ?? []))].map((trip) => t.trips.findOne({ id: trip })))).flatMap((x) => x ?? [])
      const positions = trips.flatMap((x) => positionOf(x) ?? []).sort((a, b) => b.at.localeCompare(a.at))
      return {
        number: order.number,
        customerRef: order.customer_ref,
        cargo: order.cargo,
        status: order.status as OrderStatus,
        loadOn: order.load_on,
        unloadOn: order.unload_on,
        plates: trips.flatMap((x) => x.plate || []),
        points: pointsOf(order, legs),
        // İki araçla giden yükte tek konum yanıltır.
        position: trips.length === 1 ? (positions[0] ?? null) : null,
      }
    },
  }
  return [page]
}
