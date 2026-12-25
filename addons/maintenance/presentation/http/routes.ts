import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetEquipmentType } from '../../contracts/equipment-type.ts'
import * as equipmentType from './controllers/equipment-type.controller.ts'
import { GetFailureCode } from '../../contracts/failure-code.ts'
import * as failureCode from './controllers/failure-code.controller.ts'
import { GetTeam } from '../../contracts/team.ts'
import * as team from './controllers/team.controller.ts'
import { GetChecklist } from '../../contracts/checklist.ts'
import * as checklist from './controllers/checklist.controller.ts'
import { GetEquipment, GetEquipmentTimeline } from '../../contracts/equipment.ts'
import * as equipment from './controllers/equipment.controller.ts'
import * as equipmentReports from './controllers/equipment-reports.controller.ts'
import * as performance from './controllers/performance.controller.ts'
import { GetMeter } from '../../contracts/meter.ts'
import * as meter from './controllers/meter.controller.ts'
import * as meterReports from './controllers/meter-reports.controller.ts'
import { GetMeterReading } from '../../contracts/meter-reading.ts'
import * as meterReading from './controllers/meter-reading.controller.ts'
import * as meterReadingReports from './controllers/meter-reading-reports.controller.ts'
import { GetPlan, GetPlanTimeline } from '../../contracts/plan.ts'
import * as plan from './controllers/plan.controller.ts'
import * as planReports from './controllers/plan-reports.controller.ts'
import { GetWorkOrder, GetWorkOrderTimeline } from '../../contracts/work-order.ts'
import * as workOrder from './controllers/work-order.controller.ts'
import * as workOrderExecution from './controllers/work-order-execution.controller.ts'
import * as workOrderReports from './controllers/work-order-reports.controller.ts'
import * as workOrderBoard from './controllers/work-order-board.controller.ts'
import * as workOrderCalendar from './controllers/work-order-calendar.controller.ts'
import { GetRequest, GetRequestTimeline } from '../../contracts/request.ts'
import * as request from './controllers/request.controller.ts'
import * as requestReports from './controllers/request-reports.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'equipment-types.index': {},
  'failure-codes.index': {},
  'teams.index': { mine: true },
  'checklists.index': { mine: true },
  'equipment-list.index': { mine: true, open: true },
  'meters.index': { mine: true },
  'meter-readings.index': { mine: true },
  'plans.index': { mine: true, open: true },
  'work-orders.index': { mine: true, open: true },
  'requests.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'equipment-types.show': { type: 'maintenance.equipment-type', read: GetEquipmentType, edit: 'maintenance.equipment-type.update' },
  'failure-codes.show': { type: 'maintenance.failure-code', read: GetFailureCode, edit: 'maintenance.failure-code.update' },
  'teams.show': { type: 'maintenance.team', read: GetTeam, edit: 'maintenance.team.update' },
  'checklists.show': { type: 'maintenance.checklist', read: GetChecklist, edit: 'maintenance.checklist.update' },
  'equipment-list.show': { type: 'maintenance.equipment', read: GetEquipment, edit: 'maintenance.equipment.update', timeline: GetEquipmentTimeline },
  'meters.show': { type: 'maintenance.meter', read: GetMeter, edit: 'maintenance.meter.update' },
  'meter-readings.show': { type: 'maintenance.meter-reading', read: GetMeterReading, edit: 'maintenance.meter-reading.update' },
  'plans.show': { type: 'maintenance.plan', read: GetPlan, edit: 'maintenance.plan.update', timeline: GetPlanTimeline },
  'work-orders.show': { type: 'maintenance.work-order', read: GetWorkOrder, edit: 'maintenance.work-order.update', timeline: GetWorkOrderTimeline },
  'requests.show': { type: 'maintenance.request', read: GetRequest, edit: 'maintenance.request.update', timeline: GetRequestTimeline },
  // atlas:records
}

/** Bakım ekranları: /maintenance/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('maintenance.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('maintenance.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('maintenance.settings.manage'), settings.update],
    ['GET', '/equipment-types', 'equipment-types.index', p('maintenance.equipment-type.read'), equipmentType.index],
    ['GET', '/equipment-types/new', 'equipment-types.new', p('maintenance.equipment-type.create'), equipmentType.create],
    ['POST', '/equipment-types', 'equipment-types.store', p('maintenance.equipment-type.create'), equipmentType.store],
    ['POST', '/equipment-types/defaults', 'equipment-types.defaults', p('maintenance.equipment-type.create'), equipmentType.loadDefaults],
    ['GET', '/equipment-types/:id', 'equipment-types.show', p('maintenance.equipment-type.read'), equipmentType.show],
    ['POST', '/equipment-types/:id', 'equipment-types.update', p('maintenance.equipment-type.update'), equipmentType.update],
    ['GET', '/equipment-types/:id/delete', 'equipment-types.delete', p('maintenance.equipment-type.delete'), equipmentType.confirmDelete],
    ['POST', '/equipment-types/:id/delete', 'equipment-types.destroy', p('maintenance.equipment-type.delete'), equipmentType.destroy],
    ['GET', '/failure-codes', 'failure-codes.index', p('maintenance.failure-code.read'), failureCode.index],
    ['GET', '/failure-codes/new', 'failure-codes.new', p('maintenance.failure-code.create'), failureCode.create],
    ['POST', '/failure-codes', 'failure-codes.store', p('maintenance.failure-code.create'), failureCode.store],
    ['POST', '/failure-codes/defaults', 'failure-codes.defaults', p('maintenance.failure-code.create'), failureCode.loadDefaults],
    ['GET', '/failure-codes/:id', 'failure-codes.show', p('maintenance.failure-code.read'), failureCode.show],
    ['POST', '/failure-codes/:id', 'failure-codes.update', p('maintenance.failure-code.update'), failureCode.update],
    ['GET', '/failure-codes/:id/delete', 'failure-codes.delete', p('maintenance.failure-code.delete'), failureCode.confirmDelete],
    ['POST', '/failure-codes/:id/delete', 'failure-codes.destroy', p('maintenance.failure-code.delete'), failureCode.destroy],
    ['GET', '/teams', 'teams.index', p('maintenance.team.read'), team.index],
    ['GET', '/teams/new', 'teams.new', p('maintenance.team.create'), team.create],
    ['POST', '/teams', 'teams.store', p('maintenance.team.create'), team.store],
    ['GET', '/teams/:id', 'teams.show', p('maintenance.team.read'), team.show],
    ['POST', '/teams/:id', 'teams.update', p('maintenance.team.update'), team.update],
    ['GET', '/teams/:id/delete', 'teams.delete', p('maintenance.team.delete'), team.confirmDelete],
    ['POST', '/teams/:id/delete', 'teams.destroy', p('maintenance.team.delete'), team.destroy],
    ['GET', '/checklists', 'checklists.index', p('maintenance.checklist.read'), checklist.index],
    ['GET', '/checklists/new', 'checklists.new', p('maintenance.checklist.create'), checklist.create],
    ['POST', '/checklists', 'checklists.store', p('maintenance.checklist.create'), checklist.store],
    ['GET', '/checklists/:id', 'checklists.show', p('maintenance.checklist.read'), checklist.show],
    ['POST', '/checklists/:id', 'checklists.update', p('maintenance.checklist.update'), checklist.update],
    ['GET', '/checklists/:id/delete', 'checklists.delete', p('maintenance.checklist.delete'), checklist.confirmDelete],
    ['POST', '/checklists/:id/delete', 'checklists.destroy', p('maintenance.checklist.delete'), checklist.destroy],
    ['GET', '/equipment-list', 'equipment-list.index', p('maintenance.equipment.read'), equipment.index],
    ['GET', '/equipment-list/new', 'equipment-list.new', p('maintenance.equipment.create'), equipment.create],
    ['GET', '/equipment-list/export', 'equipment-list.export', p('maintenance.equipment.export'), equipmentReports.exportAll],
    ['GET', '/equipment-list/performance', 'equipment-list.performance', p('maintenance.equipment.report'), performance.show],
    ['GET', '/equipment-list/performance/export', 'equipment-list.performance-export', p('maintenance.equipment.report'), performance.exportCsv],
    ['POST', '/equipment-list', 'equipment-list.store', p('maintenance.equipment.create'), equipment.store],
    ['GET', '/equipment-list/:id', 'equipment-list.show', p('maintenance.equipment.read'), equipment.show],
    ['POST', '/equipment-list/:id', 'equipment-list.update', p('maintenance.equipment.update'), equipment.update],
    ['GET', '/equipment-list/:id/delete', 'equipment-list.delete', p('maintenance.equipment.delete'), equipment.confirmDelete],
    ['POST', '/equipment-list/:id/delete', 'equipment-list.destroy', p('maintenance.equipment.delete'), equipment.destroy],
    ['POST', '/equipment-list/:id/down', 'equipment-list.down', p('maintenance.equipment.down'), equipment.act('down')],
    ['POST', '/equipment-list/:id/maintain', 'equipment-list.maintain', p('maintenance.equipment.maintain'), equipment.act('maintain')],
    ['POST', '/equipment-list/:id/up', 'equipment-list.up', p('maintenance.equipment.up'), equipment.act('up')],
    ['POST', '/equipment-list/:id/retire', 'equipment-list.retire', p('maintenance.equipment.retire'), equipment.act('retire')],
    ['POST', '/equipment-list/:id/restore', 'equipment-list.restore', p('maintenance.equipment.restore'), equipment.act('restore')],
    ['GET', '/meters', 'meters.index', p('maintenance.meter.read'), meter.index],
    ['GET', '/meters/new', 'meters.new', p('maintenance.meter.create'), meter.create],
    ['GET', '/meters/export', 'meters.export', p('maintenance.meter.export'), meterReports.exportAll],
    ['POST', '/meters', 'meters.store', p('maintenance.meter.create'), meter.store],
    ['GET', '/meters/:id', 'meters.show', p('maintenance.meter.read'), meter.show],
    ['POST', '/meters/:id', 'meters.update', p('maintenance.meter.update'), meter.update],
    ['GET', '/meters/:id/delete', 'meters.delete', p('maintenance.meter.delete'), meter.confirmDelete],
    ['POST', '/meters/:id/delete', 'meters.destroy', p('maintenance.meter.delete'), meter.destroy],
    ['GET', '/meter-readings', 'meter-readings.index', p('maintenance.meter-reading.read'), meterReading.index],
    ['GET', '/meter-readings/new', 'meter-readings.new', p('maintenance.meter-reading.create'), meterReading.create],
    ['GET', '/meter-readings/export', 'meter-readings.export', p('maintenance.meter-reading.export'), meterReadingReports.exportAll],
    ['POST', '/meter-readings', 'meter-readings.store', p('maintenance.meter-reading.create'), meterReading.store],
    ['GET', '/meter-readings/:id', 'meter-readings.show', p('maintenance.meter-reading.read'), meterReading.show],
    ['POST', '/meter-readings/:id', 'meter-readings.update', p('maintenance.meter-reading.update'), meterReading.update],
    ['GET', '/meter-readings/:id/delete', 'meter-readings.delete', p('maintenance.meter-reading.delete'), meterReading.confirmDelete],
    ['POST', '/meter-readings/:id/delete', 'meter-readings.destroy', p('maintenance.meter-reading.delete'), meterReading.destroy],
    ['GET', '/plans', 'plans.index', p('maintenance.plan.read'), plan.index],
    ['GET', '/plans/new', 'plans.new', p('maintenance.plan.create'), plan.create],
    ['GET', '/plans/export', 'plans.export', p('maintenance.plan.export'), planReports.exportAll],
    ['POST', '/plans/run', 'plans.run', p('maintenance.plan.run'), plan.run],
    ['POST', '/plans', 'plans.store', p('maintenance.plan.create'), plan.store],
    ['GET', '/plans/:id', 'plans.show', p('maintenance.plan.read'), plan.show],
    ['POST', '/plans/:id', 'plans.update', p('maintenance.plan.update'), plan.update],
    ['GET', '/plans/:id/delete', 'plans.delete', p('maintenance.plan.delete'), plan.confirmDelete],
    ['POST', '/plans/:id/delete', 'plans.destroy', p('maintenance.plan.delete'), plan.destroy],
    ['POST', '/plans/:id/pause', 'plans.pause', p('maintenance.plan.pause'), plan.act('pause')],
    ['POST', '/plans/:id/resume', 'plans.resume', p('maintenance.plan.resume'), plan.act('resume')],
    ['GET', '/work-orders', 'work-orders.index', p('maintenance.work-order.read'), workOrder.index],
    ['GET', '/work-orders/new', 'work-orders.new', p('maintenance.work-order.create'), workOrder.create],
    ['GET', '/work-orders/export', 'work-orders.export', p('maintenance.work-order.export'), workOrderReports.exportAll],
    ['GET', '/work-orders/reports/summary', 'work-orders.report-summary', p('maintenance.work-order.report'), workOrderReports.report('summary')],
    ['GET', '/work-orders/reports/summary/export', 'work-orders.report-summary-export', p('maintenance.work-order.export'), workOrderReports.exportReport('summary')],
    ['GET', '/work-orders/board', 'work-orders.board', p('maintenance.work-order.read'), workOrderBoard.board],
    ['GET', '/work-orders/calendar', 'work-orders.calendar', p('maintenance.work-order.read'), workOrderCalendar.calendar],
    ['POST', '/work-orders', 'work-orders.store', p('maintenance.work-order.create'), workOrder.store],
    ['GET', '/work-orders/:id', 'work-orders.show', p('maintenance.work-order.read'), workOrder.show],
    ['POST', '/work-orders/:id', 'work-orders.update', p('maintenance.work-order.update'), workOrder.update],
    ['GET', '/work-orders/:id/delete', 'work-orders.delete', p('maintenance.work-order.delete'), workOrder.confirmDelete],
    ['POST', '/work-orders/:id/delete', 'work-orders.destroy', p('maintenance.work-order.delete'), workOrder.destroy],
    ['POST', '/work-orders/:id/checks', 'work-orders.checks', p('maintenance.work-order.execute'), workOrderExecution.saveChecks],
    ['POST', '/work-orders/:id/parts', 'work-orders.parts', p('maintenance.work-order.execute'), workOrderExecution.parts],
    ['POST', '/work-orders/:id/labor', 'work-orders.labor', p('maintenance.work-order.execute'), workOrderExecution.labor],
    ['POST', '/work-orders/:id/follow-up', 'work-orders.follow-up', p('maintenance.work-order.create'), workOrderExecution.followUp],
    ['POST', '/work-orders/:id/schedule', 'work-orders.schedule', p('maintenance.work-order.schedule'), workOrder.act('schedule')],
    ['POST', '/work-orders/:id/start', 'work-orders.start', p('maintenance.work-order.start'), workOrder.act('start')],
    ['POST', '/work-orders/:id/wait', 'work-orders.wait', p('maintenance.work-order.wait'), workOrder.act('wait')],
    ['POST', '/work-orders/:id/resume', 'work-orders.resume', p('maintenance.work-order.resume'), workOrder.act('resume')],
    ['POST', '/work-orders/:id/complete', 'work-orders.complete', p('maintenance.work-order.complete'), workOrder.act('complete')],
    ['POST', '/work-orders/:id/verify', 'work-orders.verify', p('maintenance.work-order.verify'), workOrder.act('verify')],
    ['POST', '/work-orders/:id/cancel', 'work-orders.cancel', p('maintenance.work-order.cancel'), workOrder.act('cancel')],
    ['POST', '/work-orders/:id/move', 'work-orders.move', p('maintenance.work-order.read'), workOrderBoard.move],
    ['GET', '/requests', 'requests.index', p('maintenance.request.read'), request.index],
    ['GET', '/requests/new', 'requests.new', p('maintenance.request.create'), request.create],
    ['GET', '/requests/export', 'requests.export', p('maintenance.request.export'), requestReports.exportAll],
    ['GET', '/requests/reports/summary', 'requests.report-summary', p('maintenance.request.report'), requestReports.report('summary')],
    ['GET', '/requests/reports/summary/export', 'requests.report-summary-export', p('maintenance.request.export'), requestReports.exportReport('summary')],
    ['POST', '/requests', 'requests.store', p('maintenance.request.create'), request.store],
    ['GET', '/requests/:id', 'requests.show', p('maintenance.request.read'), request.show],
    ['POST', '/requests/:id', 'requests.update', p('maintenance.request.update'), request.update],
    ['GET', '/requests/:id/delete', 'requests.delete', p('maintenance.request.delete'), request.confirmDelete],
    ['POST', '/requests/:id/delete', 'requests.destroy', p('maintenance.request.delete'), request.destroy],
    ['POST', '/requests/:id/accept', 'requests.accept', p('maintenance.request.accept'), request.act('accept')],
    ['POST', '/requests/:id/reject', 'requests.reject', p('maintenance.request.reject'), request.act('reject')],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
