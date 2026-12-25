/** Servisler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ServiceRefs } from '../../application/service.ts'
import type { FleetTables } from '../../application/tables.ts'

export const serviceRefs = (t: Pick<FleetTables, 'vehicles' | 'serviceTypes'>): ServiceRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
  typeId: (id) => t.serviceTypes.findOne({ id }),
})
