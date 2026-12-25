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
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'departments.index': {},
  'positions.index': {},
  'employees.index': { mine: 'Yalnızca kendi kaydım' },
  'termination-codes.index': {},
  'employments.index': { mine: true, open: true },
  'leave-types.index': {},
  'leave-entitlements.index': { mine: true },
  'leave-requests.index': { mine: 'Onayı bende olanlar', open: true },
  'holidays.index': {},
  // atlas:lists
}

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
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
