/** Sürücü atamaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { AssignmentRefs } from '../../application/assignment.ts'
import type { FleetTables } from '../../application/tables.ts'

export const assignmentRefs = (t: Pick<FleetTables, 'vehicles' | 'drivers'>): AssignmentRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
  driverId: (id) => t.drivers.findOne({ id }),
})
