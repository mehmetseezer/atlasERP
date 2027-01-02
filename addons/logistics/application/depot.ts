/**
 * İşin depomuzdaki kaydı (ADR-0074). Araç atanınca stoktan mal kabul ya da sevk emri istenir; iş ya da sefer değişince emir
 * izler, iş araçtan çıkınca iptal edilir. Miktarı depo kendi ekranında onaylar; onaylanan kayıt buradan değişmez.
 */
import { ConflictError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetDepotChoices, ListOrderDepotRecords, type DepotChoicesDto, type DepotRecordDto, type OrderGoodsLine } from '../contracts/index.ts'
import type { DepotOrder, LogisticsDeps } from './deps.ts'
import type { OrderRow } from './order.ts'
import type { TripRow } from './trip.ts'

const driverOf = async ({ t, s }: LogisticsDeps, trip: TripRow): Promise<string> =>
  (trip.carrier_driver_id ? (await t.carrierDrivers.findOne({ id: trip.carrier_driver_id }))?.name : trip.driver_id ? (await s.driver(trip.driver_id))?.name : '') ?? ''

async function depotOrder(deps: LogisticsDeps, order: OrderRow): Promise<DepotOrder> {
  const trip = (await deps.t.trips.findOne({ id: order.trip_id! }))!
  return {
    orderId: order.id,
    orderNo: order.number,
    direction: order.depot as 'in' | 'out',
    warehouseId: order.warehouse_id!,
    partnerId: order.customer_id,
    ...(order.goods_owner === 'customer' ? { ownerId: order.customer_id } : {}),
    date: order.depot === 'in' ? (order.unload_on ?? order.load_on) : order.load_on,
    plate: trip.plate,
    driverName: await driverOf(deps, trip),
    deliveryAddress: order.depot === 'out' ? [order.unload_address, order.unload_place].filter(Boolean).join(', ') : '',
    goods: JSON.parse(order.goods) as OrderGoodsLine[],
  }
}

/** Açık depo kaydını iptal eder; depo malı almış ya da vermişse iş geri alınamaz. */
async function closeDepot({ t, depot }: LogisticsDeps, order: OrderRow): Promise<Partial<OrderRow>> {
  if (!order.depot_transfer_id || !depot.ready()) return {}
  if ((await depot.close(order.id)).completed)
    throw new ConflictError(__('{number} işinin malı depoda işlendi ({transfer}). Önce depodan o kaydın iadesini alın.', { number: order.number, transfer: order.depot_transfer_no }))
  const patch = { depot_transfer_id: null, depot_transfer_no: '' }
  await t.orders.update({ id: order.id }, patch)
  return patch
}

/** İşin araçtan çıkarılması ve seferin iptali; `order` değişiklikten önceki satırdır. */
export const releaseDepot = closeDepot

const GOODS = ['depot', 'warehouse_id', 'goods_owner', 'goods', 'customer_id'] as const
const TRAVEL = ['load_on', 'unload_on', 'unload_place', 'unload_address'] as const

/** Araç atandıktan ya da iş kaydedildikten sonra depo kaydını işle eşitler; satırda değişen kolonları döner. */
export async function syncDepot(deps: LogisticsDeps, orderId: string, before?: OrderRow): Promise<Partial<OrderRow>> {
  const { t, depot } = deps
  const order = (await t.orders.findOne({ id: orderId }))!
  if (!depot.ready() || !order.trip_id) return {}
  const closed = before && GOODS.some((c) => before[c] !== order[c]) ? await closeDepot(deps, order) : {}
  if (!order.depot) return closed
  if (order.depot_transfer_id && !('depot_transfer_id' in closed)) {
    if (!before || TRAVEL.some((c) => before[c] !== order[c])) await depot.update(await depotOrder(deps, order))
    return {}
  }
  const { id, number } = await depot.open(await depotOrder(deps, order))
  const patch = { depot_transfer_id: id, depot_transfer_no: number }
  await t.orders.update({ id: order.id }, patch)
  return patch
}

/** Seferin aracı ya da şoförü değişince işlerinin açık depo kayıtları da değişir. */
export async function syncTripDepot(deps: LogisticsDeps, tripId: string): Promise<void> {
  for (const order of await deps.t.orders.find({ trip_id: tripId })) if (order.depot_transfer_id) await syncDepot(deps, order.id)
}

export function depotQueryHandlers({ depot }: LogisticsDeps) {
  const access = { permission: 'logistics.order.read' } as const
  const choices: QueryHandlerRegistration<Record<string, never>, DepotChoicesDto | null> = {
    query: GetDepotChoices,
    access,
    handle: async () => (depot.ready() ? depot.choices() : null),
  }
  const records: QueryHandlerRegistration<{ orderId: string }, DepotRecordDto[]> = {
    query: ListOrderDepotRecords,
    access,
    validate(input) {
      const r = new InputReader(input)
      const orderId = r.text('orderId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { orderId }
    },
    handle: async ({ orderId }) => (depot.ready() ? depot.records(orderId) : []),
  }
  return [choices, records]
}
