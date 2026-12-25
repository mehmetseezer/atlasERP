/** İzin talepleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { LeaveRequestRefs } from '../../application/leave-request.ts'
import type { HrTables } from '../../application/tables.ts'

export const leaveRequestRefs = (t: Pick<HrTables, 'employees' | 'leaveTypes'>): LeaveRequestRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  typeId: (id) => t.leaveTypes.findOne({ id }),
  typeIdValues: async (id) => {
    const r = await t.leaveTypes.findOne({ id })
    return r && { label: r.name, requiresDocument: r.requires_document === 1 }
  },
})
