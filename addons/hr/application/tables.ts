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
import type { EmployeeIdentityRow, SgkFilingRow } from './rows.ts'
import type { AssetIssueRow } from './asset-issue.ts'
import type { DocumentTypeRow } from './document-type.ts'
import type { DocumentRequirementRow } from './document-requirement.ts'
import type { EmployeeDocumentRow } from './employee-document.ts'
import type { ShiftRow } from './shift.ts'
import type { ShiftAssignmentRow } from './shift-assignment.ts'
import type { ExpenseCategoryRow } from './expense-category.ts'
import type { ExpenseRow } from './expense.ts'
import type { ExpenseLineRow } from './expense-line.ts'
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
  assetIssues: ScopedTable<AssetIssueRow>
  documentTypes: ScopedTable<DocumentTypeRow>
  documentRequirements: ScopedTable<DocumentRequirementRow>
  employeeDocuments: ScopedTable<EmployeeDocumentRow>
  shifts: ScopedTable<ShiftRow>
  shiftAssignments: ScopedTable<ShiftAssignmentRow>
  expenseCategories: ScopedTable<ExpenseCategoryRow>
  expenses: ScopedTable<ExpenseRow>
  expenseLines: ScopedTable<ExpenseLineRow>
  sgkFilings: ScopedTable<SgkFilingRow>
  // atlas:table-types
}
