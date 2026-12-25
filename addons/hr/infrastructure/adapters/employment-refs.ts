/** İstihdam dönemleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { EmploymentRefs } from '../../application/employment.ts'
import type { HrTables } from '../../application/tables.ts'

export const employmentRefs = (t: Pick<HrTables, 'employees' | 'departments' | 'positions' | 'terminationCodes'>): EmploymentRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  departmentId: (id) => t.departments.findOne({ id }),
  positionId: (id) => t.positions.findOne({ id }),
  managerId: (id) => t.employees.findOne({ id }),
  terminationCodeId: (id) => t.terminationCodes.findOne({ id }),
})
