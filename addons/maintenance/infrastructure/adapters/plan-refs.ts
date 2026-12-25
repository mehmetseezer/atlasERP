/** Bakım planları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { PlanRefs } from '../../application/plan.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const planRefs = (t: Pick<MaintenanceTables, 'equipmentList' | 'meters' | 'checklists' | 'teams'>, bus: () => QueryBus): PlanRefs => ({
  equipmentId: (id) => t.equipmentList.findOne({ id }),
  meterId: (id) => t.meters.findOne({ id }),
  checklistId: (id) => t.checklists.findOne({ id }),
  teamId: (id) => t.teams.findOne({ id }),
  technicianId: (id) => bus().ask(BaseGetUser, { id }),
})
