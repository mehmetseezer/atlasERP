/** Görev durumları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { TaskStatusRefs } from '../../application/task-status.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const taskStatusRefs = (t: Pick<ProjectTables, 'projects'>): TaskStatusRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
})
