/** Seferin iş kuralları. */
import { ConflictError, __ } from '@atlas/kernel'
import type { TripDocumentInput, TripInput } from '../contracts/index.ts'
import { tripTotals } from '../domain/trip.ts'
import { carrierProblem } from './checks.ts'
import { releaseDepot, syncTripDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import { recalculate, requireValidDocuments, rollUp, TRIP } from './flow.ts'
import { NO_POSITION } from './position.ts'
import { invalid, type RecordRules } from './rules.ts'
import type { TripRow } from './trip.ts'

export function tripRules(deps: LogisticsDeps): RecordRules<TripInput, TripRow> {
  const { t, s } = deps
  return {
    async write(input, _ctx, before) {
      const billed = before?.bill_id && (await s.invoiceExists('purchase', before.bill_id))
      const { carrierExtra } = tripTotals((input as TripDocumentInput).lines)
      const samePrice = Number(before?.purchase_amount ?? 0) === Number(input.purchaseAmount ?? 0) && Number(before?.carrier_extra ?? 0) === Number(carrierExtra)
      if (billed && (before.carrier_id !== (input.carrierId ?? null) || !samePrice)) throw new ConflictError(__('Nakliyecinin faturası açılmış; nakliyeci, tutar ve faturasına yazılan giderler değişmez. Önce faturayı finansta silin ya da iptal edin.'))

      if (input.source === 'own') {
        if (input.driverId && input.driverId !== before?.driver_id && (await s.driver(input.driverId))?.active === false) throw invalid('driverId', __('sürücü etkin değil'))
        if (before && before.vehicle_id === input.vehicleId) return {}
        const vehicle = await s.vehicle(input.vehicleId!)
        if (vehicle && !vehicle.active) throw invalid('vehicleId', __('araç kullanımda değil'))
        return { plate: vehicle?.plate ?? '' }
      }
      const carrier = (await t.carriers.findOne({ id: input.carrierId! }))!
      const problem = before?.carrier_id === carrier.id ? undefined : carrierProblem(carrier)
      if (problem) throw invalid('carrierId', problem)
      const vehicle = input.carrierVehicleId ? await t.carrierVehicles.findOne({ id: input.carrierVehicleId }) : undefined
      if (vehicle && vehicle.carrier_id !== carrier.id) throw invalid('carrierVehicleId', __('araç bu nakliyecinin değil'))
      const driver = input.carrierDriverId ? await t.carrierDrivers.findOne({ id: input.carrierDriverId }) : undefined
      if (driver && driver.carrier_id !== carrier.id) throw invalid('carrierDriverId', __('şoför bu nakliyecinin değil'))
      return { plate: vehicle?.plate ?? '' }
    },
    async saved(row, ctx, before) {
      const link = before ? {} : { token: await ctx.publicLinks.issue(TRIP, row.id) }
      if (!before) await t.trips.update({ id: row.id }, link)
      if (before && (['plate', 'driver_id', 'carrier_driver_id'] as const).some((c) => before[c] !== row[c])) await syncTripDepot(deps, row.id)
      return { ...link, ...(await recalculate(deps, row.id)) }
    },
    async remove(row) {
      if (await t.tripAdvances.count({ trip_id: row.id })) throw new ConflictError(__('Seferde avans var; önce avansı geri çekin.'))
      if (await t.orders.count({ trip_id: row.id })) throw new ConflictError(__('Seferde taşıma işi var; önce işleri araçtan çıkarın ya da seferi iptal edin.'))
    },
    async step(id, row, ctx) {
      const orders = await t.orders.find({ trip_id: row.id })
      if (id === 'depart') {
        if (!orders.length) throw new ConflictError(__('Seferde taşıma işi yok. İşi açıp "Araç ata" ile bu sefere ekleyin.'))
        if (row.vehicle_id) {
          const other = await t.trips.findOne({ vehicle_id: row.vehicle_id, status: 'on_road' })
          if (other) throw new ConflictError(__('{plate} şu an {number} seferinde yolda.', { plate: row.plate, number: other.number }))
        }
        await requireValidDocuments(deps, ctx, row)
      }
      if (id === 'complete' && orders.some((o) => o.status === 'planned' || o.status === 'in_transit')) throw new ConflictError(__('Teslim edilmemiş taşıma işi var; son iş teslim edilince sefer kendiliğinden tamamlanır.'))
      if (id === 'cancel' && (await t.tripAdvances.count({ trip_id: row.id }))) throw new ConflictError(__('Seferde avans var; önce avansı geri çekin.'))
      if (id === 'cancel' && orders.some((o) => o.status !== 'planned')) throw new ConflictError(__('Yüklenmiş işi olan sefer iptal edilemez.'))
      return id === 'complete' ? NO_POSITION : {}
    },
    async stepped(id, row, ctx) {
      const updated_at = ctx.now().toISOString()
      if (id === 'depart') await t.orders.update({ trip_id: row.id, status: 'planned' }, { status: 'in_transit', updated_at })
      if (id === 'depart') await rollUp(t, await t.orders.find({ trip_id: row.id }))
      if (id === 'cancel') {
        const orders = await t.orders.find({ trip_id: row.id })
        for (const order of orders) await releaseDepot(deps, order)
        await t.orders.update({ trip_id: row.id, status: 'planned' }, { status: 'requested', trip_id: null, cost: null, profit: null, updated_at })
        await rollUp(t, orders)
        await ctx.publicLinks.revoke(TRIP, row.id)
        return recalculate(deps, row.id)
      }
      if (id === 'complete') await ctx.publicLinks.revoke(TRIP, row.id)
      return {}
    },
  }
}
