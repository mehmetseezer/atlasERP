/** Vardiya atamaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ShiftAssignmentRefs } from '../../application/shift-assignment.ts'
import type { HrTables } from '../../application/tables.ts'

export const shiftAssignmentRefs = (t: Pick<HrTables, 'employees' | 'shifts'>, bus: () => QueryBus): ShiftAssignmentRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  shiftId: (id) => t.shifts.findOne({ id }),
  plannedByUserId: (id) => bus().ask(BaseGetUser, { id }),
})
