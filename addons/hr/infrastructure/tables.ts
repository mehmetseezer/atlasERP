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
import type { EmployeeIdentityRow, SgkFilingRow } from '../application/rows.ts'
import type { AssetIssueRow } from '../application/asset-issue.ts'
import type { DocumentTypeRow } from '../application/document-type.ts'
import type { DocumentRequirementRow } from '../application/document-requirement.ts'
import type { EmployeeDocumentRow } from '../application/employee-document.ts'
import type { ShiftRow } from '../application/shift.ts'
import type { ShiftAssignmentRow } from '../application/shift-assignment.ts'
import type { ExpenseCategoryRow } from '../application/expense-category.ts'
import type { ExpenseRow } from '../application/expense.ts'
import type { ExpenseLineRow } from '../application/expense-line.ts'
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
    assetIssues: data.table<AssetIssueRow>('hr_asset_issues'),
    documentTypes: data.table<DocumentTypeRow>('hr_document_types'),
    documentRequirements: data.table<DocumentRequirementRow>('hr_document_requirements'),
    employeeDocuments: data.table<EmployeeDocumentRow>('hr_employee_documents'),
    shifts: data.table<ShiftRow>('hr_shifts'),
    shiftAssignments: data.table<ShiftAssignmentRow>('hr_shift_assignments'),
    expenseCategories: data.table<ExpenseCategoryRow>('hr_expense_categories'),
    expenses: data.table<ExpenseRow>('hr_expenses'),
    expenseLines: data.table<ExpenseLineRow>('hr_expense_lines'),
    sgkFilings: data.table<SgkFilingRow>('hr_sgk_filings'),
    // atlas:tables
  }
}
