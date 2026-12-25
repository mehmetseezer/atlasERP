/** Zaman kayıtları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TimesheetRefs } from '../../application/timesheet.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const timesheetRefs = (t: Pick<ProjectTables, 'projects' | 'tasks'>, bus: () => QueryBus): TimesheetRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
  taskId: (id) => t.tasks.findOne({ id }),
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
