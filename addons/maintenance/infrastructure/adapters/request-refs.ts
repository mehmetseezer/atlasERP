/** Arıza bildirimleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { RequestRefs } from '../../application/request.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const requestRefs = (t: Pick<MaintenanceTables, 'equipmentList' | 'failureCodes'>, bus: () => QueryBus): RequestRefs => ({
  equipmentId: (id) => t.equipmentList.findOne({ id }),
  failureCodeId: (id) => t.failureCodes.findOne({ id }),
  reportedById: (id) => bus().ask(BaseGetUser, { id }),
})
