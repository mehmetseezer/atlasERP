/** Hasar ve cezalar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { IncidentRefs } from '../../application/incident.ts'
import type { FleetTables } from '../../application/tables.ts'

export const incidentRefs = (t: Pick<FleetTables, 'vehicles' | 'drivers'>): IncidentRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
  driverId: (id) => t.drivers.findOne({ id }),
})
