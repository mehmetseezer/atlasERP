/** Proje masrafları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ExpenseRefs } from '../../application/expense.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const expenseRefs = (t: Pick<ProjectTables, 'projects'>): ExpenseRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
})
