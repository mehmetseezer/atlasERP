import { translated } from '@atlas/kernel'
import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as department from './controllers/department.controller.ts'
import * as position from './controllers/position.controller.ts'
import * as employee from './controllers/employee.controller.ts'
import * as employeeReports from './controllers/employee-reports.controller.ts'
import * as terminationCode from './controllers/termination-code.controller.ts'
import * as employment from './controllers/employment.controller.ts'
import * as employmentReports from './controllers/employment-reports.controller.ts'
import * as leaveType from './controllers/leave-type.controller.ts'
import * as leaveEntitlement from './controllers/leave-entitlement.controller.ts'
import * as leaveEntitlementReports from './controllers/leave-entitlement-reports.controller.ts'
import * as leaveRequest from './controllers/leave-request.controller.ts'
import * as leaveRequestReports from './controllers/leave-request-reports.controller.ts'
import * as leaveRequestCalendar from './controllers/leave-request-calendar.controller.ts'
import * as holiday from './controllers/holiday.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as overviewPage from './pages/overview.page.ts'
import { GetDepartment } from '../../contracts/department.ts'
import { GetPosition } from '../../contracts/position.ts'
import { GetEmployee, GetEmployeeTimeline } from '../../contracts/employee.ts'
import { GetTerminationCode } from '../../contracts/termination-code.ts'
import { GetEmployment, GetEmploymentTimeline } from '../../contracts/employment.ts'
import { GetLeaveType } from '../../contracts/leave-type.ts'
import { GetLeaveEntitlement } from '../../contracts/leave-entitlement.ts'
import { GetLeaveRequest, GetLeaveRequestTimeline } from '../../contracts/leave-request.ts'
import { GetHoliday } from '../../contracts/holiday.ts'
import { GetAssetIssue, GetAssetIssueTimeline } from '../../contracts/asset-issue.ts'
import * as assetIssue from './controllers/asset-issue.controller.ts'
import * as assetIssueReports from './controllers/asset-issue-reports.controller.ts'
import { GetDocumentType } from '../../contracts/document-type.ts'
import * as documentType from './controllers/document-type.controller.ts'
import { GetDocumentRequirement } from '../../contracts/document-requirement.ts'
import * as documentRequirement from './controllers/document-requirement.controller.ts'
import { GetEmployeeDocument, GetEmployeeDocumentTimeline } from '../../contracts/employee-document.ts'
import * as employeeDocument from './controllers/employee-document.controller.ts'
import * as employeeDocumentReports from './controllers/employee-document-reports.controller.ts'
import { GetShift } from '../../contracts/shift.ts'
import * as shift from './controllers/shift.controller.ts'
import { GetShiftAssignment, GetShiftAssignmentTimeline } from '../../contracts/shift-assignment.ts'
import * as shiftAssignment from './controllers/shift-assignment.controller.ts'
import * as shiftAssignmentReports from './controllers/shift-assignment-reports.controller.ts'
import { GetExpenseCategory } from '../../contracts/expense-category.ts'
import * as expenseCategory from './controllers/expense-category.controller.ts'
import { GetExpense, GetExpenseTimeline } from '../../contracts/expense.ts'
import * as expense from './controllers/expense.controller.ts'
import * as expenseReports from './controllers/expense-reports.controller.ts'
import * as staff from './controllers/staff.controller.ts'
import * as sgkFilings from './controllers/sgk-filings.controller.ts'
import * as hiring from './controllers/hiring.controller.ts'
import * as exit from './controllers/exit.controller.ts'
import * as bulk from './controllers/bulk.controller.ts'
import * as printouts from './controllers/printouts.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = translated({
  'departments.index': {},
  'positions.index': {},
  'employees.index': { mine: 'Yalnızca kendi kaydım' },
  'termination-codes.index': {},
  'employments.index': { mine: true, open: true },
  'leave-types.index': {},
  'leave-entitlements.index': { mine: true },
  'leave-requests.index': { mine: 'Onayı bende olanlar', open: true },
  'holidays.index': {},
  'asset-issues.index': { mine: true, open: true },
  'document-types.index': {},
  'document-requirements.index': { mine: true },
  'employee-documents.index': { mine: true },
  'shifts.index': {},
  'shift-assignments.index': { mine: true },
  'expense-categories.index': {},
  'expenses.index': { mine: true, open: true },
  // atlas:lists
})

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'departments.show': { type: 'hr.department', read: GetDepartment, edit: 'hr.department.update' },
  'positions.show': { type: 'hr.position', read: GetPosition, edit: 'hr.position.update' },
  'employees.show': { type: 'hr.employee', read: GetEmployee, edit: 'hr.employee.update', timeline: GetEmployeeTimeline },
  'termination-codes.show': { type: 'hr.termination-code', read: GetTerminationCode, edit: 'hr.termination-code.update' },
  'employments.show': { type: 'hr.employment', read: GetEmployment, edit: 'hr.employment.update', timeline: GetEmploymentTimeline },
  'leave-types.show': { type: 'hr.leave-type', read: GetLeaveType, edit: 'hr.leave-type.update' },
  'leave-entitlements.show': { type: 'hr.leave-entitlement', read: GetLeaveEntitlement, edit: 'hr.leave-entitlement.update' },
  'leave-requests.show': { type: 'hr.leave-request', read: GetLeaveRequest, edit: 'hr.leave-request.update', timeline: GetLeaveRequestTimeline },
  'holidays.show': { type: 'hr.holiday', read: GetHoliday, edit: 'hr.holiday.update' },
  'asset-issues.show': { type: 'hr.asset-issue', read: GetAssetIssue, edit: 'hr.asset-issue.update', timeline: GetAssetIssueTimeline },
  'document-types.show': { type: 'hr.document-type', read: GetDocumentType, edit: 'hr.document-type.update' },
  'document-requirements.show': { type: 'hr.document-requirement', read: GetDocumentRequirement, edit: 'hr.document-requirement.update' },
  'employee-documents.show': { type: 'hr.employee-document', read: GetEmployeeDocument, edit: 'hr.employee-document.update', timeline: GetEmployeeDocumentTimeline },
  'shifts.show': { type: 'hr.shift', read: GetShift, edit: 'hr.shift.update' },
  'shift-assignments.show': { type: 'hr.shift-assignment', read: GetShiftAssignment, edit: 'hr.shift-assignment.update', timeline: GetShiftAssignmentTimeline },
  'expense-categories.show': { type: 'hr.expense-category', read: GetExpenseCategory, edit: 'hr.expense-category.update' },
  'expenses.show': { type: 'hr.expense', read: GetExpense, edit: 'hr.expense.update', timeline: GetExpenseTimeline },
  // atlas:records
}

/** İnsan kaynakları ekranları: /hr/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('hr.workspace.read'), workspace.index],
    ['GET', '/departments', 'departments.index', p('hr.department.read'), department.index],
    ['GET', '/departments/new', 'departments.new', p('hr.department.create'), department.create],
    ['POST', '/departments', 'departments.store', p('hr.department.create'), department.store],
    ['GET', '/departments/:id', 'departments.show', p('hr.department.read'), department.show],
    ['POST', '/departments/:id', 'departments.update', p('hr.department.update'), department.update],
    ['GET', '/departments/:id/delete', 'departments.delete', p('hr.department.delete'), department.confirmDelete],
    ['POST', '/departments/:id/delete', 'departments.destroy', p('hr.department.delete'), department.destroy],
    ['GET', '/positions', 'positions.index', p('hr.position.read'), position.index],
    ['GET', '/positions/new', 'positions.new', p('hr.position.create'), position.create],
    ['POST', '/positions', 'positions.store', p('hr.position.create'), position.store],
    ['GET', '/positions/:id', 'positions.show', p('hr.position.read'), position.show],
    ['POST', '/positions/:id', 'positions.update', p('hr.position.update'), position.update],
    ['GET', '/positions/:id/delete', 'positions.delete', p('hr.position.delete'), position.confirmDelete],
    ['POST', '/positions/:id/delete', 'positions.destroy', p('hr.position.delete'), position.destroy],
    ['GET', '/employees', 'employees.index', p('hr.employee.read'), employee.index],
    ['GET', '/employees/new', 'employees.new', p('hr.employee.create'), employee.create],
    ['GET', '/employees/export', 'employees.export', p('hr.employee.export'), employeeReports.exportAll],
    ['GET', '/employees/reports/headcount', 'employees.report-headcount', p('hr.employee.report'), employeeReports.report('headcount')],
    ['GET', '/employees/reports/headcount/export', 'employees.report-headcount-export', p('hr.employee.export'), employeeReports.exportReport('headcount')],
    ['POST', '/employees', 'employees.store', p('hr.employee.create'), employee.store],
    ['GET', '/employees/:id', 'employees.show', p('hr.employee.read'), employee.show],
    ['POST', '/employees/:id', 'employees.update', p('hr.employee.update'), employee.update],
    ['POST', '/employees/:id/identity', 'employees.identity', p('hr.employee.sensitive'), employee.identity],
    ['POST', '/employees/:id/identity/update', 'employees.identity-update', p('hr.employee.sensitive'), employee.updateIdentity],
    ['GET', '/employees/:id/delete', 'employees.delete', p('hr.employee.delete'), employee.confirmDelete],
    ['POST', '/employees/:id/delete', 'employees.destroy', p('hr.employee.delete'), employee.destroy],
    ['GET', '/termination-codes', 'termination-codes.index', p('hr.termination-code.read'), terminationCode.index],
    ['GET', '/termination-codes/new', 'termination-codes.new', p('hr.termination-code.create'), terminationCode.create],
    ['POST', '/termination-codes', 'termination-codes.store', p('hr.termination-code.create'), terminationCode.store],
    ['POST', '/termination-codes/defaults', 'termination-codes.defaults', p('hr.termination-code.create'), terminationCode.loadDefaults],
    ['GET', '/termination-codes/:id', 'termination-codes.show', p('hr.termination-code.read'), terminationCode.show],
    ['POST', '/termination-codes/:id', 'termination-codes.update', p('hr.termination-code.update'), terminationCode.update],
    ['GET', '/termination-codes/:id/delete', 'termination-codes.delete', p('hr.termination-code.delete'), terminationCode.confirmDelete],
    ['POST', '/termination-codes/:id/delete', 'termination-codes.destroy', p('hr.termination-code.delete'), terminationCode.destroy],
    ['GET', '/employments', 'employments.index', p('hr.employment.read'), employment.index],
    ['GET', '/employments/new', 'employments.new', p('hr.employment.create'), employment.create],
    ['GET', '/employments/export', 'employments.export', p('hr.employment.export'), employmentReports.exportAll],
    ['GET', '/employments/reports/turnover', 'employments.report-turnover', p('hr.employment.report'), employmentReports.report('turnover')],
    ['GET', '/employments/reports/turnover/export', 'employments.report-turnover-export', p('hr.employment.export'), employmentReports.exportReport('turnover')],
    ['POST', '/employments', 'employments.store', p('hr.employment.create'), employment.store],
    ['GET', '/employments/:id', 'employments.show', p('hr.employment.read'), employment.show],
    ['POST', '/employments/:id', 'employments.update', p('hr.employment.update'), employment.update],
    ['GET', '/employments/:id/delete', 'employments.delete', p('hr.employment.delete'), employment.confirmDelete],
    ['POST', '/employments/:id/delete', 'employments.destroy', p('hr.employment.delete'), employment.destroy],
    ['POST', '/employments/:id/start', 'employments.start', p('hr.employment.start'), employment.act('start')],
    ['POST', '/employments/:id/terminate', 'employments.terminate', p('hr.employment.terminate'), employment.act('terminate')],
    ['GET', '/leave-types', 'leave-types.index', p('hr.leave-type.read'), leaveType.index],
    ['GET', '/leave-types/new', 'leave-types.new', p('hr.leave-type.create'), leaveType.create],
    ['POST', '/leave-types', 'leave-types.store', p('hr.leave-type.create'), leaveType.store],
    ['POST', '/leave-types/defaults', 'leave-types.defaults', p('hr.leave-type.create'), leaveType.loadDefaults],
    ['GET', '/leave-types/:id', 'leave-types.show', p('hr.leave-type.read'), leaveType.show],
    ['POST', '/leave-types/:id', 'leave-types.update', p('hr.leave-type.update'), leaveType.update],
    ['GET', '/leave-types/:id/delete', 'leave-types.delete', p('hr.leave-type.delete'), leaveType.confirmDelete],
    ['POST', '/leave-types/:id/delete', 'leave-types.destroy', p('hr.leave-type.delete'), leaveType.destroy],
    ['GET', '/leave-entitlements', 'leave-entitlements.index', p('hr.leave-entitlement.read'), leaveEntitlement.index],
    ['GET', '/leave-entitlements/new', 'leave-entitlements.new', p('hr.leave-entitlement.create'), leaveEntitlement.create],
    ['GET', '/leave-entitlements/export', 'leave-entitlements.export', p('hr.leave-entitlement.export'), leaveEntitlementReports.exportAll],
    ['POST', '/leave-entitlements', 'leave-entitlements.store', p('hr.leave-entitlement.create'), leaveEntitlement.store],
    ['POST', '/leave-entitlements/calculate', 'leave-entitlements.calculate', p('hr.leave-entitlement.create'), leaveEntitlement.calculate],
    ['GET', '/leave-balances', 'leave-balances.index', p('hr.leave-request.read'), leaveEntitlement.balances],
    ['GET', '/leave-entitlements/:id', 'leave-entitlements.show', p('hr.leave-entitlement.read'), leaveEntitlement.show],
    ['POST', '/leave-entitlements/:id', 'leave-entitlements.update', p('hr.leave-entitlement.update'), leaveEntitlement.update],
    ['GET', '/leave-entitlements/:id/delete', 'leave-entitlements.delete', p('hr.leave-entitlement.delete'), leaveEntitlement.confirmDelete],
    ['POST', '/leave-entitlements/:id/delete', 'leave-entitlements.destroy', p('hr.leave-entitlement.delete'), leaveEntitlement.destroy],
    ['GET', '/leave-requests', 'leave-requests.index', p('hr.leave-request.read'), leaveRequest.index],
    ['GET', '/leave-requests/new', 'leave-requests.new', p('hr.leave-request.create'), leaveRequest.create],
    ['GET', '/leave-requests/export', 'leave-requests.export', p('hr.leave-request.export'), leaveRequestReports.exportAll],
    ['GET', '/leave-requests/reports/usage', 'leave-requests.report-usage', p('hr.leave-request.report'), leaveRequestReports.report('usage')],
    ['GET', '/leave-requests/reports/usage/export', 'leave-requests.report-usage-export', p('hr.leave-request.export'), leaveRequestReports.exportReport('usage')],
    ['GET', '/leave-requests/calendar', 'leave-requests.calendar', p('hr.leave-request.read'), leaveRequestCalendar.calendar],
    ['POST', '/leave-requests', 'leave-requests.store', p('hr.leave-request.create'), leaveRequest.store],
    ['GET', '/leave-requests/:id', 'leave-requests.show', p('hr.leave-request.read'), leaveRequest.show],
    ['POST', '/leave-requests/:id', 'leave-requests.update', p('hr.leave-request.update'), leaveRequest.update],
    ['GET', '/leave-requests/:id/delete', 'leave-requests.delete', p('hr.leave-request.delete'), leaveRequest.confirmDelete],
    ['POST', '/leave-requests/:id/delete', 'leave-requests.destroy', p('hr.leave-request.delete'), leaveRequest.destroy],
    ['POST', '/leave-requests/:id/submit', 'leave-requests.submit', p('hr.leave-request.submit'), leaveRequest.act('submit')],
    ['POST', '/leave-requests/:id/approve', 'leave-requests.approve', p('hr.leave-request.approve'), leaveRequest.act('approve')],
    ['POST', '/leave-requests/:id/reject', 'leave-requests.reject', p('hr.leave-request.reject'), leaveRequest.act('reject')],
    ['POST', '/leave-requests/:id/cancel', 'leave-requests.cancel', p('hr.leave-request.cancel'), leaveRequest.act('cancel')],
    ['POST', '/leave-requests/:id/shorten', 'leave-requests.shorten', p('hr.leave-request.cancel'), leaveRequest.shorten],
    ['GET', '/holidays', 'holidays.index', p('hr.holiday.read'), holiday.index],
    ['GET', '/holidays/new', 'holidays.new', p('hr.holiday.create'), holiday.create],
    ['POST', '/holidays', 'holidays.store', p('hr.holiday.create'), holiday.store],
    ['POST', '/holidays/defaults', 'holidays.defaults', p('hr.holiday.create'), holiday.loadDefaults],
    ['GET', '/holidays/:id', 'holidays.show', p('hr.holiday.read'), holiday.show],
    ['POST', '/holidays/:id', 'holidays.update', p('hr.holiday.update'), holiday.update],
    ['GET', '/holidays/:id/delete', 'holidays.delete', p('hr.holiday.delete'), holiday.confirmDelete],
    ['POST', '/holidays/:id/delete', 'holidays.destroy', p('hr.holiday.delete'), holiday.destroy],
    ['GET', '/settings', 'settings.show', p('hr.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('hr.settings.manage'), settings.update],
    ['GET', '/pages/overview', 'pages.overview', p('hr.overview-page.read'), overviewPage.show],
    ['GET', '/asset-issues', 'asset-issues.index', p('hr.asset-issue.read'), assetIssue.index],
    ['GET', '/asset-issues/new', 'asset-issues.new', p('hr.asset-issue.create'), assetIssue.create],
    ['GET', '/asset-issues/export', 'asset-issues.export', p('hr.asset-issue.export'), assetIssueReports.exportAll],
    ['GET', '/asset-issues/reports/summary', 'asset-issues.report-summary', p('hr.asset-issue.report'), assetIssueReports.report('summary')],
    ['GET', '/asset-issues/reports/summary/export', 'asset-issues.report-summary-export', p('hr.asset-issue.export'), assetIssueReports.exportReport('summary')],
    ['POST', '/asset-issues', 'asset-issues.store', p('hr.asset-issue.create'), assetIssue.store],
    ['GET', '/asset-issues/:id', 'asset-issues.show', p('hr.asset-issue.read'), assetIssue.show],
    ['POST', '/asset-issues/:id', 'asset-issues.update', p('hr.asset-issue.update'), assetIssue.update],
    ['GET', '/asset-issues/:id/delete', 'asset-issues.delete', p('hr.asset-issue.delete'), assetIssue.confirmDelete],
    ['POST', '/asset-issues/:id/delete', 'asset-issues.destroy', p('hr.asset-issue.delete'), assetIssue.destroy],
    ['POST', '/asset-issues/:id/issue', 'asset-issues.issue', p('hr.asset-issue.issue'), assetIssue.act('issue')],
    ['POST', '/asset-issues/:id/return', 'asset-issues.return', p('hr.asset-issue.return'), assetIssue.act('return')],
    ['POST', '/asset-issues/:id/lose', 'asset-issues.lose', p('hr.asset-issue.lose'), assetIssue.act('lose')],
    ['GET', '/document-types', 'document-types.index', p('hr.document-type.read'), documentType.index],
    ['GET', '/document-types/new', 'document-types.new', p('hr.document-type.create'), documentType.create],
    ['POST', '/document-types', 'document-types.store', p('hr.document-type.create'), documentType.store],
    ['POST', '/document-types/defaults', 'document-types.defaults', p('hr.document-type.create'), documentType.loadDefaults],
    ['GET', '/document-types/:id', 'document-types.show', p('hr.document-type.read'), documentType.show],
    ['POST', '/document-types/:id', 'document-types.update', p('hr.document-type.update'), documentType.update],
    ['GET', '/document-types/:id/delete', 'document-types.delete', p('hr.document-type.delete'), documentType.confirmDelete],
    ['POST', '/document-types/:id/delete', 'document-types.destroy', p('hr.document-type.delete'), documentType.destroy],
    ['GET', '/document-requirements', 'document-requirements.index', p('hr.document-requirement.read'), documentRequirement.index],
    ['GET', '/document-requirements/new', 'document-requirements.new', p('hr.document-requirement.create'), documentRequirement.create],
    ['POST', '/document-requirements', 'document-requirements.store', p('hr.document-requirement.create'), documentRequirement.store],
    ['GET', '/document-requirements/:id', 'document-requirements.show', p('hr.document-requirement.read'), documentRequirement.show],
    ['POST', '/document-requirements/:id', 'document-requirements.update', p('hr.document-requirement.update'), documentRequirement.update],
    ['GET', '/document-requirements/:id/delete', 'document-requirements.delete', p('hr.document-requirement.delete'), documentRequirement.confirmDelete],
    ['POST', '/document-requirements/:id/delete', 'document-requirements.destroy', p('hr.document-requirement.delete'), documentRequirement.destroy],
    ['GET', '/employee-documents', 'employee-documents.index', p('hr.employee-document.read'), employeeDocument.index],
    ['GET', '/employee-documents/new', 'employee-documents.new', p('hr.employee-document.create'), employeeDocument.create],
    ['GET', '/employee-documents/export', 'employee-documents.export', p('hr.employee-document.export'), employeeDocumentReports.exportAll],
    ['POST', '/employee-documents', 'employee-documents.store', p('hr.employee-document.create'), employeeDocument.store],
    ['GET', '/employee-documents/:id', 'employee-documents.show', p('hr.employee-document.read'), employeeDocument.show],
    ['POST', '/employee-documents/:id', 'employee-documents.update', p('hr.employee-document.update'), employeeDocument.update],
    ['GET', '/employee-documents/:id/delete', 'employee-documents.delete', p('hr.employee-document.delete'), employeeDocument.confirmDelete],
    ['POST', '/employee-documents/:id/delete', 'employee-documents.destroy', p('hr.employee-document.delete'), employeeDocument.destroy],
    ['GET', '/shifts', 'shifts.index', p('hr.shift.read'), shift.index],
    ['GET', '/shifts/new', 'shifts.new', p('hr.shift.create'), shift.create],
    ['POST', '/shifts', 'shifts.store', p('hr.shift.create'), shift.store],
    ['POST', '/shifts/defaults', 'shifts.defaults', p('hr.shift.create'), shift.loadDefaults],
    ['GET', '/shifts/:id', 'shifts.show', p('hr.shift.read'), shift.show],
    ['POST', '/shifts/:id', 'shifts.update', p('hr.shift.update'), shift.update],
    ['GET', '/shifts/:id/delete', 'shifts.delete', p('hr.shift.delete'), shift.confirmDelete],
    ['POST', '/shifts/:id/delete', 'shifts.destroy', p('hr.shift.delete'), shift.destroy],
    ['GET', '/shift-assignments', 'shift-assignments.index', p('hr.shift-assignment.read'), shiftAssignment.index],
    ['GET', '/shift-assignments/new', 'shift-assignments.new', p('hr.shift-assignment.create'), shiftAssignment.create],
    ['GET', '/shift-assignments/export', 'shift-assignments.export', p('hr.shift-assignment.export'), shiftAssignmentReports.exportAll],
    ['POST', '/shift-assignments', 'shift-assignments.store', p('hr.shift-assignment.create'), shiftAssignment.store],
    ['GET', '/shift-assignments/:id', 'shift-assignments.show', p('hr.shift-assignment.read'), shiftAssignment.show],
    ['POST', '/shift-assignments/:id', 'shift-assignments.update', p('hr.shift-assignment.update'), shiftAssignment.update],
    ['GET', '/shift-assignments/:id/delete', 'shift-assignments.delete', p('hr.shift-assignment.delete'), shiftAssignment.confirmDelete],
    ['POST', '/shift-assignments/:id/delete', 'shift-assignments.destroy', p('hr.shift-assignment.delete'), shiftAssignment.destroy],
    ['GET', '/expense-categories', 'expense-categories.index', p('hr.expense-category.read'), expenseCategory.index],
    ['GET', '/expense-categories/new', 'expense-categories.new', p('hr.expense-category.create'), expenseCategory.create],
    ['POST', '/expense-categories', 'expense-categories.store', p('hr.expense-category.create'), expenseCategory.store],
    ['POST', '/expense-categories/defaults', 'expense-categories.defaults', p('hr.expense-category.create'), expenseCategory.loadDefaults],
    ['GET', '/expense-categories/:id', 'expense-categories.show', p('hr.expense-category.read'), expenseCategory.show],
    ['POST', '/expense-categories/:id', 'expense-categories.update', p('hr.expense-category.update'), expenseCategory.update],
    ['GET', '/expense-categories/:id/delete', 'expense-categories.delete', p('hr.expense-category.delete'), expenseCategory.confirmDelete],
    ['POST', '/expense-categories/:id/delete', 'expense-categories.destroy', p('hr.expense-category.delete'), expenseCategory.destroy],
    ['GET', '/expenses', 'expenses.index', p('hr.expense.read'), expense.index],
    ['GET', '/expenses/new', 'expenses.new', p('hr.expense.create'), expense.create],
    ['GET', '/expenses/export', 'expenses.export', p('hr.expense.export'), expenseReports.exportAll],
    ['GET', '/expenses/reports/summary', 'expenses.report-summary', p('hr.expense.report'), expenseReports.report('summary')],
    ['GET', '/expenses/reports/summary/export', 'expenses.report-summary-export', p('hr.expense.export'), expenseReports.exportReport('summary')],
    ['POST', '/expenses', 'expenses.store', p('hr.expense.create'), expense.store],
    ['GET', '/expenses/:id', 'expenses.show', p('hr.expense.read'), expense.show],
    ['POST', '/expenses/:id', 'expenses.update', p('hr.expense.update'), expense.update],
    ['GET', '/expenses/:id/delete', 'expenses.delete', p('hr.expense.delete'), expense.confirmDelete],
    ['POST', '/expenses/:id/delete', 'expenses.destroy', p('hr.expense.delete'), expense.destroy],
    ['POST', '/expenses/:id/submit', 'expenses.submit', p('hr.expense.submit'), expense.act('submit')],
    ['POST', '/expenses/:id/approve', 'expenses.approve', p('hr.expense.approve'), expense.act('approve')],
    ['POST', '/expenses/:id/reject', 'expenses.reject', p('hr.expense.reject'), expense.act('reject')],
    ['POST', '/expenses/:id/pay', 'expenses.pay', p('hr.expense.pay'), expense.act('pay')],
    ['POST', '/expenses/:id/cancel', 'expenses.cancel', p('hr.expense.cancel'), expense.act('cancel')],
    ['GET', '/me', 'me.show', p('hr.self-service.use'), staff.me],
    ['POST', '/me', 'me.update', p('hr.self-service.use'), staff.updateMe],
    ['GET', '/document-gaps', 'document-gaps.index', p('hr.employee-document.read'), staff.documents],
    ['GET', '/shift-plan', 'shift-plan.index', p('hr.shift-assignment.read'), staff.shifts],
    ['GET', '/organization', 'organization.index', p('hr.department.read'), staff.organization],
    ['GET', '/asset-issues/:id/print', 'asset-issues.print', p('hr.asset-issue.read'), staff.handover],
    ['GET', '/sgk-filings', 'sgk-filings.index', p('hr.sgk-filing.manage'), sgkFilings.index],
    ['POST', '/sgk-filings', 'sgk-filings.record', p('hr.sgk-filing.manage'), sgkFilings.record],
    ['POST', '/sgk-filings/undo', 'sgk-filings.undo', p('hr.sgk-filing.manage'), sgkFilings.undo],
    ['GET', '/hiring/new', 'hiring.new', p('hr.employee.create'), hiring.create],
    ['POST', '/hiring/new', 'hiring.store', p('hr.employee.create'), hiring.store],
    ['GET', '/employments/:id/exit', 'employments.exit', p('hr.employment.update'), exit.show],
    ['POST', '/employments/:id/exit', 'employments.exit-store', p('hr.employment.update'), exit.store],
    ['GET', '/employments/:id/certificate', 'employments.certificate', p('hr.employment.read'), printouts.certificate],
    ['GET', '/leave-requests/:id/print', 'leave-requests.print', p('hr.leave-request.read'), printouts.leaveForm],
    ['GET', '/employees/:id/leave-register', 'employees.leave-register', p('hr.leave-request.read'), printouts.leaveRegister],
    ['GET', '/people-import', 'people-import.new', p('hr.employee.import'), bulk.people],
    ['POST', '/people-import', 'people-import.store', p('hr.employee.import'), bulk.importPeople],
    ['GET', '/bulk-leave', 'bulk-leave.new', p('hr.leave-request.bulk'), bulk.leave],
    ['POST', '/bulk-leave', 'bulk-leave.store', p('hr.leave-request.bulk'), bulk.createLeave],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name], ...(name === 'people-import.store' ? { uploads: true } : {}) })
}
