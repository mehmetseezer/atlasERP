/** Departmanlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { DepartmentRefs } from '../../application/department.ts'
import type { HrTables } from '../../application/tables.ts'

export const departmentRefs = (t: Pick<HrTables, 'departments' | 'employees'>): DepartmentRefs => ({
  parentId: (id) => t.departments.findOne({ id }),
  managerId: (id) => t.employees.findOne({ id }),
})
