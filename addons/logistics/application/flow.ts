/** Taşıma işi ile sefer arasındaki akış: araç verme, sefere ekleme, kârın hesaplanması ve seferin tamamlanması. */
import { ConflictError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { normalizePlate } from '../domain/plate.ts'
import { tripResult } from '../domain/profit.ts'
import { tripChecks } from './checks.ts'
import type { LogisticsDeps } from './deps.ts'
import { invalid } from './rules.ts'
import { loadSettings } from './settings.ts'
import type { TripRow } from './trip.ts'

export const TRIP = 'logistics.trip'

/** Kesinleşen nakliyeci faturası varsa maliyet anlaşılandan değil faturadan gelir. Satış, maliyet ve kârı seferde ve işlerinde yeniden yazar; seferin yeni değerlerini döner. */
export async function recalculate({ t }: LogisticsDeps, tripId: string): Promise<Pick<TripRow, 'revenue' | 'cost' | 'profit'>> {
  const trip = (await t.trips.findOne({ id: tripId }))!
  const orders = await t.orders.find({ trip_id: tripId }, { orderBy: [['number', 'asc']] })
  const { revenue, cost, profit, shares } = tripResult(orders.map((o) => o.sale_amount), trip.billed_amount ?? trip.purchase_amount, trip.amount_total)
  for (const [i, order] of orders.entries()) await t.orders.update({ id: order.id }, shares[i]!)
  const result = { revenue, cost, profit }
  await t.trips.update({ id: tripId }, result)
  return result
}

/** Nakliyecinin aracı plakasıyla bulunur; yoksa onun adına kaydedilir. */
export async function carrierVehicle({ t }: LogisticsDeps, ctx: HandlerContext, carrierId: string, text: string, trailer = ''): Promise<string> {
  const plate = normalizePlate(text)
  if (!plate) throw invalid('plate', __('geçerli bir plaka yazın'))
  const found = await t.carrierVehicles.findOne({ plate })
  if (found) {
    if (found.carrier_id !== carrierId) throw invalid('plate', __('bu plaka başka bir nakliyecide kayıtlı'))
    if (trailer) await t.carrierVehicles.update({ id: found.id }, { trailer_plate: normalizePlate(trailer), updated_at: ctx.now().toISOString() })
    return found.id
  }
  const now = ctx.now().toISOString()
  const id = ctx.newId()
  await t.carrierVehicles.insert({
    id,
    company_id: ctx.companyId!,
    plate,
    carrier_id: carrierId,
    ownership: 'unknown',
    owner_name: '',
    body: null,
    trailer_plate: normalizePlate(trailer),
    capacity_kg: null,
    active: 1,
    notes: '',
    version: 1,
    created_at: now,
    updated_at: now,
  })
  return id
}

/** Süresi dolmuş belgeyle yük alınmaz; ayardan uyarıya indirilebilir. */
export async function requireValidDocuments(deps: LogisticsDeps, ctx: HandlerContext, trip: TripRow): Promise<void> {
  if (!(await loadSettings(deps.t.settings)).blockExpired) return
  const expired = (await tripChecks(deps, trip, localDate(ctx.now()))).filter((c) => c.state === 'expired')
  if (expired.length) throw new ConflictError(__('Süresi dolmuş belge var: {list}. Belgeyi yenileyin ya da başka araç seçin.', { list: expired.map((c) => `${c.label} (${c.detail})`).join(', ') }))
}

/** Seferin son işi de teslim edilince sefer tamamlanır. */
export async function completeWhenDelivered({ t }: LogisticsDeps, ctx: HandlerContext, tripId: string): Promise<void> {
  const trip = (await t.trips.findOne({ id: tripId }))!
  if (trip.status !== 'planned' && trip.status !== 'on_road') return
  if ((await t.orders.find({ trip_id: tripId })).some((o) => o.status === 'planned' || o.status === 'in_transit')) return
  const today = localDate(ctx.now())
  await t.trips.update({ id: tripId }, { status: 'completed', departed_on: trip.departed_on ?? today, completed_on: today, updated_at: ctx.now().toISOString() })
  await ctx.publicLinks.revoke(TRIP, tripId)
}
