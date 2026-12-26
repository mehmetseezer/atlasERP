/** Hakedişler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ProgressBillRefs } from '../../application/progress-bill.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const progressBillRefs = (t: Pick<ProjectTables, 'projects'>): ProgressBillRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
})
