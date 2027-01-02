/** Taşıma işi, teklif, belge ve dış aracın iş kuralları. */
import { ConflictError, __ } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'
import type { CarrierVehicleInput, DocumentInput, OfferInput, OrderInput } from '../contracts/index.ts'
import { normalizePlate } from '../domain/plate.ts'
import { invoiceOrder } from './billing.ts'
import type { CarrierVehicleRow } from './carrier-vehicle.ts'
import { carrierProblem } from './checks.ts'
import { releaseDepot, syncDepot, syncTripDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import type { DocumentRow } from './document.ts'
import { carrierVehicle, completeWhenDelivered, recalculate, requireValidDocuments } from './flow.ts'
import type { OfferRow } from './offer.ts'
import type { OrderRow } from './order.ts'
import { invalid, type RecordRules } from './rules.ts'
import { openTripFor } from './trip-open.ts'

export function orderRules(deps: LogisticsDeps): RecordRules<OrderInput, OrderRow> {
  const { t, s } = deps
  const fresh = async (id: string): Promise<Partial<OrderRow>> => {
    const { cost, profit } = (await t.orders.findOne({ id }))!
    return { cost, profit }
  }
  return {
    async saved(row, _ctx, before) {
      if (!row.trip_id) return {}
      await recalculate(deps, row.trip_id)
      return { ...(await syncDepot(deps, row.id, before)), ...(await fresh(row.id)) }
    },
    async step(id, row, ctx, asked) {
      if (id === 'release') return { trip_id: null, cost: null, profit: null, ...(await releaseDepot(deps, row)) }
      if (id === 'load') await requireValidDocuments(deps, ctx, (await t.trips.findOne({ id: row.trip_id! }))!)
      if (id === 'deliver') {
        const on = asked.delivered_on!
        if (on > localDate(ctx.now())) throw invalid('deliveredOn', __('gelecekte olamaz'))
        if (on < row.load_on) throw invalid('deliveredOn', __('yükleme gününden önce olamaz'))
      }
      if (id === 'invoice') return { invoice_id: await invoiceOrder(deps, row, localDate(ctx.now())) }
      if (id === 'uninvoice') {
        if (row.invoice_id && (await s.invoiceExists('sale', row.invoice_id))) throw new ConflictError(__('Fatura duruyor; önce finansta silin ya da iptal edin.'))
        return { invoice_id: null }
      }
      return {}
    },
    async stepped(id, row, ctx, before) {
      if (id === 'release') await recalculate(deps, before.trip_id!)
      if (id === 'deliver') await completeWhenDelivered(deps, ctx, row.trip_id!)
      if (id === 'cancel') await t.offers.update({ order_id: row.id, status: 'open' }, { status: 'rejected', updated_at: row.updated_at })
      return {}
    },
  }
}

export function offerRules(deps: LogisticsDeps): RecordRules<OfferInput, OfferRow> {
  const { t } = deps
  const waiting = async (id: string) => {
    const order = (await t.orders.findOne({ id }))!
    if (order.status !== 'requested') throw new ConflictError(__('{number} işine araç verilmiş ya da iş iptal edilmiş.', { number: order.number }))
    return order
  }
  return {
    async write(input, _ctx, before) {
      await waiting(input.orderId)
      const problem = before?.carrier_id === input.carrierId ? undefined : carrierProblem((await t.carriers.findOne({ id: input.carrierId }))!)
      if (problem) throw invalid('carrierId', problem)
      return { plate: normalizePlate(input.plate ?? '') }
    },
    async step(id, row) {
      if (id === 'accept') await waiting(row.order_id)
      return {}
    },
    /** Kabul edilen teklif seferi açar, işi ona bağlar ve işin öbür tekliflerini kapatır. */
    async stepped(id, row, ctx) {
      if (id !== 'accept') return {}
      const order = (await t.orders.lockForUpdate({ id: row.order_id }))!
      const trip = await openTripFor(deps, ctx, order, {
        source: 'carrier',
        carrierId: row.carrier_id,
        purchaseAmount: row.amount,
        ...(row.plate ? { carrierVehicleId: await carrierVehicle(deps, ctx, row.carrier_id, row.plate) } : {}),
      })
      const updated_at = ctx.now().toISOString()
      await t.orders.updateVersioned({ id: order.id }, order.version, { trip_id: trip.id, status: 'planned', updated_at })
      await syncDepot(deps, order.id)
      await recalculate(deps, trip.id)
      await t.offers.update({ order_id: order.id, status: 'open' }, { status: 'rejected', updated_at })
      return {}
    },
  }
}

const OWNER_COLUMNS = ['vehicle_id', 'driver_id', 'carrier_id', 'carrier_vehicle_id', 'carrier_driver_id'] as const
/** Bu türlerden birden çok geçerli belge olabilir; yenisi eskisinin yerine geçmez. */
const MANY = new Set(['contract', 'other'])

export function documentRules({ t }: LogisticsDeps): RecordRules<DocumentInput, DocumentRow> {
  return {
    /** Yenisi girilen belge geçmişe kalır; süresi için artık uyarı gitmez. */
    async saved(row, ctx) {
      if (MANY.has(row.type) || row.status !== 'current' || !row.valid_to) return {}
      const owner = Object.fromEntries(OWNER_COLUMNS.map((c) => [c, row[c]])) as Partial<DocumentRow>
      for (const old of await t.documents.find({ ...owner, owner: row.owner, type: row.type, status: 'current' }))
        if (old.id !== row.id && old.valid_to && old.valid_to < row.valid_to) await t.documents.update({ id: old.id }, { status: 'replaced', updated_at: ctx.now().toISOString() })
      return {}
    },
  }
}

export function carrierVehicleRules(deps: LogisticsDeps): RecordRules<CarrierVehicleInput, CarrierVehicleRow> {
  const { t } = deps
  return {
    async write(input, _ctx, before) {
      if (before && before.carrier_id !== input.carrierId && (await t.trips.count({ carrier_vehicle_id: before.id }))) throw invalid('carrierId', __('seferi olan aracın nakliyecisi değişmez'))
      return {}
    },
    async saved(row, _ctx, before) {
      if (before && before.plate !== row.plate) {
        await t.trips.update({ carrier_vehicle_id: row.id }, { plate: row.plate })
        for (const trip of await t.trips.select({ where: { carrier_vehicle_id: row.id, status: { in: ['planned', 'on_road'] } } })) await syncTripDepot(deps, trip.id)
      }
      return {}
    },
  }
}
