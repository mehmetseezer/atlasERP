import type { RegisterContext } from '@atlas/sdk'
import type { FleetTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { VehicleModelRow } from '../application/vehicle-model.ts'
import type { ServiceTypeRow } from '../application/service-type.ts'
import type { DriverRow } from '../application/driver.ts'
import type { VehicleRow } from '../application/vehicle.ts'
import type { AssignmentRow } from '../application/assignment.ts'
import type { OdometerLogRow } from '../application/odometer-log.ts'
import type { FuelLogRow } from '../application/fuel-log.ts'
import type { CardLineRow } from '../application/card-line.ts'
import type { ComplianceRow } from '../application/compliance.ts'
import type { ServiceRow } from '../application/service.ts'
import type { IncidentRow } from '../application/incident.ts'
// atlas:row-imports

export function fleetTables(data: RegisterContext['data']): FleetTables {
  return {
    settings: data.table<SettingsRow>('fleet_settings'),
    vehicleModels: data.table<VehicleModelRow>('fleet_vehicle_models'),
    serviceTypes: data.table<ServiceTypeRow>('fleet_service_types'),
    drivers: data.table<DriverRow>('fleet_drivers'),
    vehicles: data.table<VehicleRow>('fleet_vehicles'),
    assignments: data.table<AssignmentRow>('fleet_assignments'),
    odometerLogs: data.table<OdometerLogRow>('fleet_odometer_logs'),
    fuelLogs: data.table<FuelLogRow>('fleet_fuel_logs'),
    cardLines: data.table<CardLineRow>('fleet_card_lines'),
    compliances: data.table<ComplianceRow>('fleet_compliances'),
    services: data.table<ServiceRow>('fleet_services'),
    incidents: data.table<IncidentRow>('fleet_incidents'),
    // atlas:tables
  }
}
