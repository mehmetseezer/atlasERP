/** Personel belgeleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { EmployeeDocumentRefs } from '../../application/employee-document.ts'
import type { HrTables } from '../../application/tables.ts'

export const employeeDocumentRefs = (t: Pick<HrTables, 'employees' | 'documentTypes'>, bus: () => QueryBus): EmployeeDocumentRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  typeId: (id) => t.documentTypes.findOne({ id }),
  responsibleUserId: (id) => bus().ask(BaseGetUser, { id }),
})
