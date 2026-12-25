import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { DepartmentRow } from './department.ts'
import type { PositionRow } from './position.ts'
import type { EmployeeRow } from './employee.ts'
import type { TerminationCodeRow } from './termination-code.ts'
import type { EmploymentRow } from './employment.ts'
import type { LeaveTypeRow } from './leave-type.ts'
import type { LeaveEntitlementRow } from './leave-entitlement.ts'
import type { LeaveRequestRow } from './leave-request.ts'
import type { HolidayRow } from './holiday.ts'
import type { SettingsRow } from './settings.ts'
import type { EmployeeIdentityRow } from './rows.ts'
// atlas:row-imports

export interface HrTables {
  departments: ScopedTable<DepartmentRow>
  positions: ScopedTable<PositionRow>
  employees: ScopedTable<EmployeeRow>
  terminationCodes: ScopedTable<TerminationCodeRow>
  employments: ScopedTable<EmploymentRow>
  leaveTypes: ScopedTable<LeaveTypeRow>
  leaveEntitlements: ScopedTable<LeaveEntitlementRow>
  leaveRequests: ScopedTable<LeaveRequestRow>
  holidays: ScopedTable<HolidayRow>
  settings: ScopedTable<SettingsRow>
  employeeIdentities: ScopedTable<EmployeeIdentityRow>
  // atlas:table-types
}
