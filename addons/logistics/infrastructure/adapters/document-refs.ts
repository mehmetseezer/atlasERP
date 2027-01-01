/** Belgeler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetDriver as FleetGetDriver, GetVehicle as FleetGetVehicle } from '@atlas/addon-fleet/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { DocumentRefs } from '../../application/document.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const documentRefs = (t: Pick<LogisticsTables, 'carriers' | 'carrierVehicles' | 'carrierDrivers'>, bus: () => QueryBus): DocumentRefs => ({
  carrierId: (id) => t.carriers.findOne({ id }),
  carrierVehicleId: (id) => t.carrierVehicles.findOne({ id }),
  carrierDriverId: (id) => t.carrierDrivers.findOne({ id }),
  vehicleId: (id) => bus().ask(FleetGetVehicle, { id }),
  driverId: (id) => bus().ask(FleetGetDriver, { id }),
  responsibleId: (id) => bus().ask(BaseGetUser, { id }),
})
