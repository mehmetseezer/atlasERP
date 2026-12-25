/** Araçlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { VehicleRefs } from '../../application/vehicle.ts'
import type { FleetTables } from '../../application/tables.ts'

export const vehicleRefs = (t: Pick<FleetTables, 'vehicleModels'>, bus: () => QueryBus): VehicleRefs => ({
  modelId: (id) => t.vehicleModels.findOne({ id }),
  managerId: (id) => bus().ask(BaseGetUser, { id }),
})
