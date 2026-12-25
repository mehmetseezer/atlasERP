/** Bakım iş emirleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { WorkOrderRefs } from '../../application/work-order.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const workOrderRefs = (t: Pick<MaintenanceTables, 'equipmentList' | 'failureCodes' | 'teams' | 'checklists'>, bus: () => QueryBus): WorkOrderRefs => ({
  equipmentId: (id) => t.equipmentList.findOne({ id }),
  failureCodeId: (id) => t.failureCodes.findOne({ id }),
  teamId: (id) => t.teams.findOne({ id }),
  technicianId: (id) => bus().ask(BaseGetUser, { id }),
  checklistId: (id) => t.checklists.findOne({ id }),
})
