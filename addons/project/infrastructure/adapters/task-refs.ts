/** Görevler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TaskRefs } from '../../application/task.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const taskRefs = (t: Pick<ProjectTables, 'projects' | 'tasks' | 'taskStatuses'>, bus: () => QueryBus): TaskRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
  parentId: (id) => t.tasks.findOne({ id }),
  statusId: (id) => t.taskStatuses.findOne({ id }),
  assigneeId: (id) => bus().ask(BaseGetUser, { id }),
})
