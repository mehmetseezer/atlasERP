import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { VehicleModelRow } from './vehicle-model.ts'
import type { ServiceTypeRow } from './service-type.ts'
import type { DriverRow } from './driver.ts'
import type { VehicleRow } from './vehicle.ts'
import type { AssignmentRow } from './assignment.ts'
import type { OdometerLogRow } from './odometer-log.ts'
import type { FuelLogRow } from './fuel-log.ts'
import type { CardLineRow } from './card-line.ts'
import type { ComplianceRow } from './compliance.ts'
import type { ServiceRow } from './service.ts'
import type { IncidentRow } from './incident.ts'
// atlas:row-imports

export interface FleetTables {
  settings: ScopedTable<SettingsRow>
  vehicleModels: ScopedTable<VehicleModelRow>
  serviceTypes: ScopedTable<ServiceTypeRow>
  drivers: ScopedTable<DriverRow>
  vehicles: ScopedTable<VehicleRow>
  assignments: ScopedTable<AssignmentRow>
  odometerLogs: ScopedTable<OdometerLogRow>
  fuelLogs: ScopedTable<FuelLogRow>
  cardLines: ScopedTable<CardLineRow>
  compliances: ScopedTable<ComplianceRow>
  services: ScopedTable<ServiceRow>
  incidents: ScopedTable<IncidentRow>
  // atlas:table-types
}
