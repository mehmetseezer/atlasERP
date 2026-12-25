/** İzin hak edişleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { LeaveEntitlementRefs } from '../../application/leave-entitlement.ts'
import type { HrTables } from '../../application/tables.ts'

export const leaveEntitlementRefs = (t: Pick<HrTables, 'employees' | 'leaveTypes'>): LeaveEntitlementRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  typeId: (id) => t.leaveTypes.findOne({ id }),
  isAnnual: async (id) => (await t.leaveTypes.findOne({ id }))?.affects_annual === 1,
})
