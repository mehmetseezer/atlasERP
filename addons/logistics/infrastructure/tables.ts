import type { RegisterContext } from '@atlas/sdk'
import type { LogisticsTables } from '../application/tables.ts'
import type { CarrierRow } from '../application/carrier.ts'
import type { CarrierVehicleRow } from '../application/carrier-vehicle.ts'
import type { CarrierDriverRow } from '../application/carrier-driver.ts'
import type { TripRow } from '../application/trip.ts'
import type { TripLineRow } from '../application/trip-line.ts'
import type { OrderRow } from '../application/order.ts'
import type { OfferRow } from '../application/offer.ts'
import type { DocumentRow } from '../application/document.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { TripBillRow } from '../application/trip-bill-row.ts'
import type { TripAdvanceRow } from '../application/trip-advance-row.ts'
import type { RateRow } from '../application/rate.ts'
import type { ScheduleRow } from '../application/schedule.ts'
import type { ClaimRow } from '../application/claim.ts'
// atlas:row-imports

export function logisticsTables(data: RegisterContext['data']): LogisticsTables {
  return {
    carriers: data.table<CarrierRow>('logistics_carriers'),
    carrierVehicles: data.table<CarrierVehicleRow>('logistics_carrier_vehicles'),
    carrierDrivers: data.table<CarrierDriverRow>('logistics_carrier_drivers', { sealed: { national_id: { index: 'national_id_index' } } }),
    trips: data.table<TripRow>('logistics_trips'),
    tripLines: data.table<TripLineRow>('logistics_trip_lines'),
    orders: data.table<OrderRow>('logistics_orders'),
    offers: data.table<OfferRow>('logistics_offers'),
    documents: data.table<DocumentRow>('logistics_documents'),
    settings: data.table<SettingsRow>('logistics_settings'),
    tripBills: data.table<TripBillRow>('logistics_trip_bills'),
    tripAdvances: data.table<TripAdvanceRow>('logistics_trip_advances'),
    rates: data.table<RateRow>('logistics_rates'),
    schedules: data.table<ScheduleRow>('logistics_schedules'),
    claims: data.table<ClaimRow>('logistics_claims'),
    // atlas:tables
  }
}
