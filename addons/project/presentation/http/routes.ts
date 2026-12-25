import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as project from './controllers/project.controller.ts'
import * as projectReports from './controllers/project-reports.controller.ts'
import * as projectBoard from './controllers/project-board.controller.ts'
import * as member from './controllers/member.controller.ts'
import * as taskStatus from './controllers/task-status.controller.ts'
import * as task from './controllers/task.controller.ts'
import * as taskReports from './controllers/task-reports.controller.ts'
import * as taskBoard from './controllers/task-board.controller.ts'
import * as taskCalendar from './controllers/task-calendar.controller.ts'
import * as timesheet from './controllers/timesheet.controller.ts'
import * as timesheetReports from './controllers/timesheet-reports.controller.ts'
import * as week from './controllers/timesheet-week.controller.ts'
import * as approvals from './controllers/timesheet-approvals.controller.ts'
import * as billing from './controllers/billing.controller.ts'
import * as budgets from './controllers/budgets.controller.ts'
import * as overviewPage from './pages/overview.page.ts'
import { GetProject, GetProjectTimeline } from '../../contracts/project.ts'
import { GetMember, GetMemberTimeline } from '../../contracts/member.ts'
import { GetTaskStatus } from '../../contracts/task-status.ts'
import { GetTask, GetTaskTimeline } from '../../contracts/task.ts'
import { GetTimesheet, GetTimesheetTimeline } from '../../contracts/timesheet.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'projects.index': { mine: true, open: true },
  'members.index': {},
  'task-statuses.index': {},
  'tasks.index': { mine: true, open: true },
  'timesheets.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'projects.show': { type: 'project.project', read: GetProject, edit: 'project.project.update', timeline: GetProjectTimeline },
  'members.show': { type: 'project.member', read: GetMember, edit: 'project.member.update', timeline: GetMemberTimeline },
  'task-statuses.show': { type: 'project.task-status', read: GetTaskStatus, edit: 'project.task-status.update' },
  'tasks.show': { type: 'project.task', read: GetTask, edit: 'project.task.update', timeline: GetTaskTimeline },
  'timesheets.show': { type: 'project.timesheet', read: GetTimesheet, edit: 'project.timesheet.update', timeline: GetTimesheetTimeline },
  // atlas:records
}

/** Proje ekranları: /project/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('project.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('project.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('project.settings.manage'), settings.update],
    ['GET', '/projects', 'projects.index', p('project.project.read'), project.index],
    ['GET', '/projects/new', 'projects.new', p('project.project.create'), project.create],
    ['GET', '/projects/export', 'projects.export', p('project.project.export'), projectReports.exportAll],
    ['GET', '/projects/reports/summary', 'projects.report-summary', p('project.project.report'), projectReports.report('summary')],
    ['GET', '/projects/reports/summary/export', 'projects.report-summary-export', p('project.project.export'), projectReports.exportReport('summary')],
    ['GET', '/projects/board', 'projects.board', p('project.project.read'), projectBoard.board],
    ['POST', '/projects', 'projects.store', p('project.project.create'), project.store],
    ['GET', '/projects/:id', 'projects.show', p('project.project.read'), project.show],
    ['POST', '/projects/:id', 'projects.update', p('project.project.update'), project.update],
    ['GET', '/projects/:id/delete', 'projects.delete', p('project.project.delete'), project.confirmDelete],
    ['POST', '/projects/:id/delete', 'projects.destroy', p('project.project.delete'), project.destroy],
    ['POST', '/projects/:id/start', 'projects.start', p('project.project.start'), project.act('start')],
    ['POST', '/projects/:id/hold', 'projects.hold', p('project.project.hold'), project.act('hold')],
    ['POST', '/projects/:id/close', 'projects.close', p('project.project.close'), project.act('close')],
    ['POST', '/projects/:id/cancel', 'projects.cancel', p('project.project.cancel'), project.act('cancel')],
    ['POST', '/projects/:id/move', 'projects.move', p('project.project.read'), projectBoard.move],
    ['GET', '/members', 'members.index', p('project.member.read'), member.index],
    ['GET', '/members/new', 'members.new', p('project.member.create'), member.create],
    ['POST', '/members', 'members.store', p('project.member.create'), member.store],
    ['GET', '/members/:id', 'members.show', p('project.member.read'), member.show],
    ['POST', '/members/:id', 'members.update', p('project.member.update'), member.update],
    ['GET', '/members/:id/delete', 'members.delete', p('project.member.delete'), member.confirmDelete],
    ['POST', '/members/:id/delete', 'members.destroy', p('project.member.delete'), member.destroy],
    ['GET', '/task-statuses', 'task-statuses.index', p('project.task-status.read'), taskStatus.index],
    ['GET', '/task-statuses/new', 'task-statuses.new', p('project.task-status.create'), taskStatus.create],
    ['POST', '/task-statuses', 'task-statuses.store', p('project.task-status.create'), taskStatus.store],
    ['POST', '/task-statuses/defaults', 'task-statuses.defaults', p('project.task-status.create'), taskStatus.loadDefaults],
    ['GET', '/task-statuses/:id', 'task-statuses.show', p('project.task-status.read'), taskStatus.show],
    ['POST', '/task-statuses/:id', 'task-statuses.update', p('project.task-status.update'), taskStatus.update],
    ['GET', '/task-statuses/:id/delete', 'task-statuses.delete', p('project.task-status.delete'), taskStatus.confirmDelete],
    ['POST', '/task-statuses/:id/delete', 'task-statuses.destroy', p('project.task-status.delete'), taskStatus.destroy],
    ['GET', '/tasks', 'tasks.index', p('project.task.read'), task.index],
    ['GET', '/tasks/new', 'tasks.new', p('project.task.create'), task.create],
    ['GET', '/tasks/export', 'tasks.export', p('project.task.export'), taskReports.exportAll],
    ['GET', '/tasks/reports/summary', 'tasks.report-summary', p('project.task.report'), taskReports.report('summary')],
    ['GET', '/tasks/reports/summary/export', 'tasks.report-summary-export', p('project.task.export'), taskReports.exportReport('summary')],
    ['GET', '/tasks/board', 'tasks.board', p('project.task.read'), taskBoard.board],
    ['GET', '/tasks/calendar', 'tasks.calendar', p('project.task.read'), taskCalendar.calendar],
    ['POST', '/tasks', 'tasks.store', p('project.task.create'), task.store],
    ['GET', '/tasks/:id', 'tasks.show', p('project.task.read'), task.show],
    ['POST', '/tasks/:id', 'tasks.update', p('project.task.update'), task.update],
    ['GET', '/tasks/:id/delete', 'tasks.delete', p('project.task.delete'), task.confirmDelete],
    ['POST', '/tasks/:id/delete', 'tasks.destroy', p('project.task.delete'), task.destroy],
    ['POST', '/tasks/:id/move', 'tasks.move', p('project.task.update'), taskBoard.move],
    ['GET', '/timesheets', 'timesheets.index', p('project.timesheet.read'), timesheet.index],
    ['GET', '/timesheets/new', 'timesheets.new', p('project.timesheet.create'), timesheet.create],
    ['GET', '/timesheets/export', 'timesheets.export', p('project.timesheet.export'), timesheetReports.exportAll],
    ['GET', '/timesheets/reports/time', 'timesheets.report-time', p('project.timesheet.report'), timesheetReports.report('time')],
    ['GET', '/timesheets/reports/time/export', 'timesheets.report-time-export', p('project.timesheet.export'), timesheetReports.exportReport('time')],
    ['GET', '/timesheets/week', 'timesheets.week', p('project.timesheet.create'), week.show],
    ['POST', '/timesheets/week', 'timesheets.week-save', p('project.timesheet.create'), week.save],
    ['GET', '/timesheets/approvals', 'timesheets.approvals', p('project.timesheet.approve'), approvals.index],
    ['POST', '/timesheets/approvals', 'timesheets.approve-selected', p('project.timesheet.approve'), approvals.decide('approve')],
    ['POST', '/timesheets/approvals/reject', 'timesheets.reject-selected', p('project.timesheet.reject'), approvals.decide('reject')],
    ['GET', '/billing', 'billing.index', p('project.timesheet.invoice'), billing.index],
    ['POST', '/billing', 'billing.invoice', p('project.timesheet.invoice'), billing.invoice],
    ['GET', '/budgets', 'budgets.index', p('project.project.report'), budgets.index],
    ['POST', '/timesheets', 'timesheets.store', p('project.timesheet.create'), timesheet.store],
    ['GET', '/timesheets/:id', 'timesheets.show', p('project.timesheet.read'), timesheet.show],
    ['POST', '/timesheets/:id', 'timesheets.update', p('project.timesheet.update'), timesheet.update],
    ['GET', '/timesheets/:id/delete', 'timesheets.delete', p('project.timesheet.delete'), timesheet.confirmDelete],
    ['POST', '/timesheets/:id/delete', 'timesheets.destroy', p('project.timesheet.delete'), timesheet.destroy],
    ['POST', '/timesheets/:id/submit', 'timesheets.submit', p('project.timesheet.submit'), timesheet.act('submit')],
    ['POST', '/timesheets/:id/approve', 'timesheets.approve', p('project.timesheet.approve'), timesheet.act('approve')],
    ['POST', '/timesheets/:id/reject', 'timesheets.reject', p('project.timesheet.reject'), timesheet.act('reject')],
    ['POST', '/timesheets/:id/withdraw', 'timesheets.withdraw', p('project.timesheet.withdraw'), timesheet.act('withdraw')],
    ['GET', '/pages/overview', 'pages.overview', p('project.overview-page.read'), overviewPage.show],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
