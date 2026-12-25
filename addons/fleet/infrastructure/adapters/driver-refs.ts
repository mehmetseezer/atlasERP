/** Sürücüler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { DriverRefs } from '../../application/driver.ts'

export const driverRefs = (bus: () => QueryBus): DriverRefs => ({
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
