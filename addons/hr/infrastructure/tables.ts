import type { RegisterContext } from '@atlas/sdk'
import type { HrTables } from '../application/tables.ts'
import type { DepartmentRow } from '../application/department.ts'
import type { PositionRow } from '../application/position.ts'
import type { EmployeeRow } from '../application/employee.ts'
import type { TerminationCodeRow } from '../application/termination-code.ts'
import type { EmploymentRow } from '../application/employment.ts'
import type { LeaveTypeRow } from '../application/leave-type.ts'
import type { LeaveEntitlementRow } from '../application/leave-entitlement.ts'
import type { LeaveRequestRow } from '../application/leave-request.ts'
import type { HolidayRow } from '../application/holiday.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { EmployeeIdentityRow } from '../application/rows.ts'
// atlas:row-imports

export function hrTables(data: RegisterContext['data']): HrTables {
  return {
    departments: data.table<DepartmentRow>('hr_departments'),
    positions: data.table<PositionRow>('hr_positions'),
    employees: data.table<EmployeeRow>('hr_employees'),
    terminationCodes: data.table<TerminationCodeRow>('hr_termination_codes'),
    employments: data.table<EmploymentRow>('hr_employments'),
    leaveTypes: data.table<LeaveTypeRow>('hr_leave_types'),
    leaveEntitlements: data.table<LeaveEntitlementRow>('hr_leave_entitlements'),
    leaveRequests: data.table<LeaveRequestRow>('hr_leave_requests'),
    holidays: data.table<HolidayRow>('hr_holidays'),
    settings: data.table<SettingsRow>('hr_settings'),
    employeeIdentities: data.table<EmployeeIdentityRow>('hr_employee_identities'),
    // atlas:tables
  }
}
