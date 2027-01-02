import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { CarrierRow } from './carrier.ts'
import type { CarrierVehicleRow } from './carrier-vehicle.ts'
import type { CarrierDriverRow } from './carrier-driver.ts'
import type { TripRow } from './trip.ts'
import type { TripLineRow } from './trip-line.ts'
import type { OrderRow } from './order.ts'
import type { OfferRow } from './offer.ts'
import type { DocumentRow } from './document.ts'
import type { SettingsRow } from './settings.ts'
import type { TripBillRow } from './trip-bill-row.ts'
import type { TripAdvanceRow } from './trip-advance-row.ts'
import type { RateRow } from './rate.ts'
import type { ScheduleRow } from './schedule.ts'
import type { ClaimRow } from './claim.ts'
// atlas:row-imports

export interface LogisticsTables {
  carriers: ScopedTable<CarrierRow>
  carrierVehicles: ScopedTable<CarrierVehicleRow>
  carrierDrivers: ScopedTable<CarrierDriverRow>
  trips: ScopedTable<TripRow>
  tripLines: ScopedTable<TripLineRow>
  orders: ScopedTable<OrderRow>
  offers: ScopedTable<OfferRow>
  documents: ScopedTable<DocumentRow>
  settings: ScopedTable<SettingsRow>
  tripBills: ScopedTable<TripBillRow>
  tripAdvances: ScopedTable<TripAdvanceRow>
  rates: ScopedTable<RateRow>
  schedules: ScopedTable<ScheduleRow>
  claims: ScopedTable<ClaimRow>
  // atlas:table-types
}
