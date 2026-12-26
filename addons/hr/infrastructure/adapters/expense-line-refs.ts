/** Masraf talebi satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ExpenseLineRefs } from '../../application/expense-line.ts'
import type { HrTables } from '../../application/tables.ts'

export const expenseLineRefs = (t: Pick<HrTables, 'expenseCategories'>): ExpenseLineRefs => ({
  categoryId: (id) => t.expenseCategories.findOne({ id }),
})
