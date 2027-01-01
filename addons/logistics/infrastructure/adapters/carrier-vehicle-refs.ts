/** Dış araçlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { CarrierVehicleRefs } from '../../application/carrier-vehicle.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const carrierVehicleRefs = (t: Pick<LogisticsTables, 'carriers'>): CarrierVehicleRefs => ({
  carrierId: (id) => t.carriers.findOne({ id }),
})
