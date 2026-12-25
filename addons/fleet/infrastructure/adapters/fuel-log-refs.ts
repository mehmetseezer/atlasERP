/** Yakıt kayıtları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { FuelLogRefs } from '../../application/fuel-log.ts'
import type { FleetTables } from '../../application/tables.ts'

export const fuelLogRefs = (t: Pick<FleetTables, 'vehicles'>): FuelLogRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
})
