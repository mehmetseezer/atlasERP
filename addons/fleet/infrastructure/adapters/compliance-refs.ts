/** Yasal takip: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ComplianceRefs } from '../../application/compliance.ts'
import type { FleetTables } from '../../application/tables.ts'

export const complianceRefs = (t: Pick<FleetTables, 'vehicles'>): ComplianceRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
})
