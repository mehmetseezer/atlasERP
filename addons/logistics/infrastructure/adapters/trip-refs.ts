/** Seferler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetDriver as FleetGetDriver, GetVehicle as FleetGetVehicle } from '@atlas/addon-fleet/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TripRefs } from '../../application/trip.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const tripRefs = (t: Pick<LogisticsTables, 'carriers' | 'carrierVehicles' | 'carrierDrivers'>, bus: () => QueryBus): TripRefs => ({
  vehicleId: (id) => bus().ask(FleetGetVehicle, { id }),
  driverId: (id) => bus().ask(FleetGetDriver, { id }),
  carrierId: (id) => t.carriers.findOne({ id }),
  carrierVehicleId: (id) => t.carrierVehicles.findOne({ id }),
  carrierDriverId: (id) => t.carrierDrivers.findOne({ id }),
  managerId: (id) => bus().ask(BaseGetUser, { id }),
})
