/** Masraf talepleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ExpenseRefs } from '../../application/expense.ts'
import type { HrTables } from '../../application/tables.ts'

export const expenseRefs = (t: Pick<HrTables, 'employees'>): ExpenseRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
})
