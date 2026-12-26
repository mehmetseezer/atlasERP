/** Kilometre taşları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { MilestoneRefs } from '../../application/milestone.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const milestoneRefs = (t: Pick<ProjectTables, 'projects' | 'tasks'>): MilestoneRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
  taskId: (id) => t.tasks.findOne({ id }),
})
