/** Görev bağımlılıkları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { TaskLinkRefs } from '../../application/task-link.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const taskLinkRefs = (t: Pick<ProjectTables, 'tasks'>): TaskLinkRefs => ({
  fromTaskId: (id) => t.tasks.findOne({ id }),
  toTaskId: (id) => t.tasks.findOne({ id }),
})
