/** Personeller: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { EmployeeRefs } from '../../application/employee.ts'

export const employeeRefs = (bus: () => QueryBus): EmployeeRefs => ({
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
