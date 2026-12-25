/** Km okumaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { OdometerLogRefs } from '../../application/odometer-log.ts'
import type { FleetTables } from '../../application/tables.ts'

export const odometerLogRefs = (t: Pick<FleetTables, 'vehicles'>): OdometerLogRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
})
