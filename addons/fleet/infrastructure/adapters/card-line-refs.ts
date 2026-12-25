/** Yakıt kartı ekstresi: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { CardLineRefs } from '../../application/card-line.ts'
import type { FleetTables } from '../../application/tables.ts'

export const cardLineRefs = (t: Pick<FleetTables, 'vehicles'>): CardLineRefs => ({
  vehicleId: (id) => t.vehicles.findOne({ id }),
})
