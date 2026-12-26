import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetWorkcenter, GetWorkcenterTimeline } from '../../contracts/workcenter.ts'
import * as workcenter from './controllers/workcenter.controller.ts'
import * as oee from './controllers/oee.controller.ts'
import * as workcenterReports from './controllers/workcenter-reports.controller.ts'
import { GetRouting } from '../../contracts/routing.ts'
import * as routing from './controllers/routing.controller.ts'
import * as routingReports from './controllers/routing-reports.controller.ts'
import { GetBom, GetBomTimeline } from '../../contracts/bom.ts'
import * as bom from './controllers/bom.controller.ts'
import * as bomReports from './controllers/bom-reports.controller.ts'
import { GetWorkOrder, GetWorkOrderTimeline } from '../../contracts/work-order.ts'
import * as workOrder from './controllers/work-order.controller.ts'
import * as workOrderReports from './controllers/work-order-reports.controller.ts'
import * as workOrderBoard from './controllers/work-order-board.controller.ts'
import * as workOrderCalendar from './controllers/work-order-calendar.controller.ts'
import * as planningBoard from './controllers/planning-board.controller.ts'
import * as shopfloor from './controllers/shopfloor.controller.ts'
import * as subcontract from './controllers/subcontract.controller.ts'
import * as terminal from './controllers/shopfloor-terminal.controller.ts'
import { GetPlanningRule } from '../../contracts/planning-rule.ts'
import * as planningRule from './controllers/planning-rule.controller.ts'
import * as planningRuleReports from './controllers/planning-rule-reports.controller.ts'
import { GetForecast } from '../../contracts/forecast.ts'
import * as forecast from './controllers/forecast.controller.ts'
import * as forecastReports from './controllers/forecast-reports.controller.ts'
import * as mrp from './controllers/mrp.controller.ts'
import * as mrpSuggestions from './controllers/mrp-suggestions.controller.ts'
import { GetMrpRun } from '../../contracts/mrp.ts'
import { GetOperator } from '../../contracts/operator.ts'
import * as operator from './controllers/operator.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'workcenters.index': { mine: true, open: true },
  'routings.index': { mine: true },
  'boms.index': { mine: true, open: true },
  'work-orders.index': { mine: true, open: true },
  'planning-rules.index': { mine: true },
  'forecasts.index': { mine: true },
  'subcontract-jobs.index': {},
  'mrp-runs.index': {},
  'mrp-suggestions.index': {},
  'operators.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'workcenters.show': { type: 'manufacturing.workcenter', read: GetWorkcenter, edit: 'manufacturing.workcenter.update', timeline: GetWorkcenterTimeline },
  'routings.show': { type: 'manufacturing.routing', read: GetRouting, edit: 'manufacturing.routing.update' },
  'boms.show': { type: 'manufacturing.bom', read: GetBom, edit: 'manufacturing.bom.update', timeline: GetBomTimeline },
  'work-orders.show': { type: 'manufacturing.work-order', read: GetWorkOrder, edit: 'manufacturing.work-order.update', timeline: GetWorkOrderTimeline },
  'planning-rules.show': { type: 'manufacturing.planning-rule', read: GetPlanningRule, edit: 'manufacturing.planning-rule.update' },
  'forecasts.show': { type: 'manufacturing.forecast', read: GetForecast, edit: 'manufacturing.forecast.update' },
  'mrp-runs.show': { type: 'manufacturing.mrp-run', read: GetMrpRun, edit: 'manufacturing.mrp.run' },
  'operators.show': { type: 'manufacturing.operator', read: GetOperator, edit: 'manufacturing.operator.update' },
  // atlas:records
}

/** Üretim ekranları: /manufacturing/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('manufacturing.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('manufacturing.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('manufacturing.settings.manage'), settings.update],
    ['GET', '/workcenters', 'workcenters.index', p('manufacturing.workcenter.read'), workcenter.index],
    ['GET', '/workcenters/new', 'workcenters.new', p('manufacturing.workcenter.create'), workcenter.create],
    ['GET', '/workcenters/export', 'workcenters.export', p('manufacturing.workcenter.export'), workcenterReports.exportAll],
    ['GET', '/workcenters/reports/oee', 'workcenters.oee', p('manufacturing.workcenter.report'), oee.show],
    ['GET', '/workcenters/reports/oee/export', 'workcenters.oee-export', p('manufacturing.workcenter.export'), oee.exportCsv],
    ['POST', '/workcenters', 'workcenters.store', p('manufacturing.workcenter.create'), workcenter.store],
    ['GET', '/workcenters/:id', 'workcenters.show', p('manufacturing.workcenter.read'), workcenter.show],
    ['POST', '/workcenters/:id', 'workcenters.update', p('manufacturing.workcenter.update'), workcenter.update],
    ['GET', '/workcenters/:id/delete', 'workcenters.delete', p('manufacturing.workcenter.delete'), workcenter.confirmDelete],
    ['POST', '/workcenters/:id/delete', 'workcenters.destroy', p('manufacturing.workcenter.delete'), workcenter.destroy],
    ['POST', '/workcenters/:id/down', 'workcenters.down', p('manufacturing.workcenter.down'), workcenter.act('down')],
    ['POST', '/workcenters/:id/maintain', 'workcenters.maintain', p('manufacturing.workcenter.maintain'), workcenter.act('maintain')],
    ['POST', '/workcenters/:id/up', 'workcenters.up', p('manufacturing.workcenter.up'), workcenter.act('up')],
    ['POST', '/workcenters/:id/close', 'workcenters.close', p('manufacturing.workcenter.close'), workcenter.act('close')],
    ['GET', '/routings', 'routings.index', p('manufacturing.routing.read'), routing.index],
    ['GET', '/routings/new', 'routings.new', p('manufacturing.routing.create'), routing.create],
    ['GET', '/routings/export', 'routings.export', p('manufacturing.routing.export'), routingReports.exportAll],
    ['POST', '/routings', 'routings.store', p('manufacturing.routing.create'), routing.store],
    ['GET', '/routings/:id', 'routings.show', p('manufacturing.routing.read'), routing.show],
    ['POST', '/routings/:id', 'routings.update', p('manufacturing.routing.update'), routing.update],
    ['GET', '/routings/:id/delete', 'routings.delete', p('manufacturing.routing.delete'), routing.confirmDelete],
    ['POST', '/routings/:id/delete', 'routings.destroy', p('manufacturing.routing.delete'), routing.destroy],
    ['GET', '/boms', 'boms.index', p('manufacturing.bom.read'), bom.index],
    ['GET', '/boms/new', 'boms.new', p('manufacturing.bom.create'), bom.create],
    ['GET', '/boms/export', 'boms.export', p('manufacturing.bom.export'), bomReports.exportAll],
    ['POST', '/boms', 'boms.store', p('manufacturing.bom.create'), bom.store],
    ['GET', '/boms/:id', 'boms.show', p('manufacturing.bom.read'), bom.show],
    ['POST', '/boms/:id', 'boms.update', p('manufacturing.bom.update'), bom.update],
    ['GET', '/boms/:id/delete', 'boms.delete', p('manufacturing.bom.delete'), bom.confirmDelete],
    ['POST', '/boms/:id/delete', 'boms.destroy', p('manufacturing.bom.delete'), bom.destroy],
    ['POST', '/boms/:id/activate', 'boms.activate', p('manufacturing.bom.activate'), bom.act('activate')],
    ['POST', '/boms/:id/revise', 'boms.revise', p('manufacturing.bom.revise'), bom.act('revise')],
    ['POST', '/boms/:id/archive', 'boms.archive', p('manufacturing.bom.archive'), bom.act('archive')],
    ['GET', '/work-orders', 'work-orders.index', p('manufacturing.work-order.read'), workOrder.index],
    ['GET', '/work-orders/new', 'work-orders.new', p('manufacturing.work-order.create'), workOrder.create],
    ['GET', '/work-orders/export', 'work-orders.export', p('manufacturing.work-order.export'), workOrderReports.exportAll],
    ['GET', '/work-orders/reports/summary', 'work-orders.report-summary', p('manufacturing.work-order.report'), workOrderReports.report('summary')],
    ['GET', '/work-orders/reports/summary/export', 'work-orders.report-summary-export', p('manufacturing.work-order.export'), workOrderReports.exportReport('summary')],
    ['GET', '/work-orders/board', 'work-orders.board', p('manufacturing.work-order.read'), workOrderBoard.board],
    ['GET', '/work-orders/calendar', 'work-orders.calendar', p('manufacturing.work-order.read'), workOrderCalendar.calendar],
    ['POST', '/work-orders', 'work-orders.store', p('manufacturing.work-order.create'), workOrder.store],
    ['GET', '/work-orders/:id', 'work-orders.show', p('manufacturing.work-order.read'), workOrder.show],
    ['POST', '/work-orders/:id', 'work-orders.update', p('manufacturing.work-order.update'), workOrder.update],
    ['GET', '/work-orders/:id/delete', 'work-orders.delete', p('manufacturing.work-order.delete'), workOrder.confirmDelete],
    ['POST', '/work-orders/:id/delete', 'work-orders.destroy', p('manufacturing.work-order.delete'), workOrder.destroy],
    ['POST', '/work-orders/:id/release', 'work-orders.release', p('manufacturing.work-order.release'), workOrder.act('release')],
    ['POST', '/work-orders/:id/start', 'work-orders.start', p('manufacturing.work-order.start'), workOrder.act('start')],
    ['POST', '/work-orders/:id/hold', 'work-orders.hold', p('manufacturing.work-order.hold'), workOrder.act('hold')],
    ['POST', '/work-orders/:id/resume', 'work-orders.resume', p('manufacturing.work-order.resume'), workOrder.act('resume')],
    ['POST', '/work-orders/:id/complete', 'work-orders.complete', p('manufacturing.work-order.complete'), workOrder.act('complete')],
    ['POST', '/work-orders/:id/cancel', 'work-orders.cancel', p('manufacturing.work-order.cancel'), workOrder.act('cancel')],
    ['POST', '/work-orders/:id/move', 'work-orders.move', p('manufacturing.work-order.read'), workOrderBoard.move],
    ['POST', '/work-orders/:id/operation', 'work-orders.operation', p('manufacturing.shopfloor.operate'), shopfloor.operation],
    ['POST', '/work-orders/:id/consume', 'work-orders.consume', p('manufacturing.shopfloor.operate'), shopfloor.consume],
    ['POST', '/work-orders/:id/report-output', 'work-orders.report-output', p('manufacturing.shopfloor.operate'), shopfloor.reportOutput],
    ['POST', '/work-orders/:id/reserve', 'work-orders.reserve', p('manufacturing.shopfloor.operate'), shopfloor.reserve],
    ['POST', '/work-orders/:id/subcontract', 'work-orders.subcontract', p('manufacturing.subcontract.manage'), subcontract.act],
    ['GET', '/subcontract-jobs', 'subcontract-jobs.index', p('manufacturing.work-order.read'), subcontract.index],
    ['GET', '/shopfloor', 'shopfloor.show', p('manufacturing.shopfloor.operate'), terminal.list],
    ['POST', '/shopfloor/scan', 'shopfloor.scan', p('manufacturing.shopfloor.operate'), terminal.scan],
    ['GET', '/shopfloor/:id', 'shopfloor.job', p('manufacturing.shopfloor.operate'), terminal.job],
    ['POST', '/shopfloor/:id/operation', 'shopfloor.operation', p('manufacturing.shopfloor.operate'), terminal.act(shopfloor.operationCommand)],
    ['POST', '/shopfloor/:id/consume', 'shopfloor.consume', p('manufacturing.shopfloor.operate'), terminal.act(shopfloor.consumeCommand)],
    ['POST', '/shopfloor/:id/report-output', 'shopfloor.report-output', p('manufacturing.shopfloor.operate'), terminal.act(shopfloor.reportCommand)],
    ['GET', '/planning-board', 'planning-board.show', p('manufacturing.work-order.read'), planningBoard.show],
    ['POST', '/planning-board/move', 'planning-board.move', p('manufacturing.work-order.schedule'), planningBoard.move],
    ['POST', '/planning-board', 'planning-board.plan', p('manufacturing.work-order.schedule'), planningBoard.plan],
    ['GET', '/planning-rules', 'planning-rules.index', p('manufacturing.planning-rule.read'), planningRule.index],
    ['GET', '/planning-rules/new', 'planning-rules.new', p('manufacturing.planning-rule.create'), planningRule.create],
    ['GET', '/planning-rules/export', 'planning-rules.export', p('manufacturing.planning-rule.export'), planningRuleReports.exportAll],
    ['POST', '/planning-rules', 'planning-rules.store', p('manufacturing.planning-rule.create'), planningRule.store],
    ['GET', '/planning-rules/:id', 'planning-rules.show', p('manufacturing.planning-rule.read'), planningRule.show],
    ['POST', '/planning-rules/:id', 'planning-rules.update', p('manufacturing.planning-rule.update'), planningRule.update],
    ['GET', '/planning-rules/:id/delete', 'planning-rules.delete', p('manufacturing.planning-rule.delete'), planningRule.confirmDelete],
    ['POST', '/planning-rules/:id/delete', 'planning-rules.destroy', p('manufacturing.planning-rule.delete'), planningRule.destroy],
    ['GET', '/forecasts', 'forecasts.index', p('manufacturing.forecast.read'), forecast.index],
    ['GET', '/forecasts/new', 'forecasts.new', p('manufacturing.forecast.create'), forecast.create],
    ['GET', '/forecasts/export', 'forecasts.export', p('manufacturing.forecast.export'), forecastReports.exportAll],
    ['POST', '/forecasts', 'forecasts.store', p('manufacturing.forecast.create'), forecast.store],
    ['GET', '/forecasts/:id', 'forecasts.show', p('manufacturing.forecast.read'), forecast.show],
    ['POST', '/forecasts/:id', 'forecasts.update', p('manufacturing.forecast.update'), forecast.update],
    ['GET', '/forecasts/:id/delete', 'forecasts.delete', p('manufacturing.forecast.delete'), forecast.confirmDelete],
    ['POST', '/forecasts/:id/delete', 'forecasts.destroy', p('manufacturing.forecast.delete'), forecast.destroy],
    ['GET', '/mrp-runs', 'mrp-runs.index', p('manufacturing.mrp.read'), mrp.index],
    ['POST', '/mrp-runs', 'mrp-runs.run', p('manufacturing.mrp.run'), mrp.run],
    ['GET', '/mrp-runs/:id', 'mrp-runs.show', p('manufacturing.mrp.read'), mrp.show],
    ['GET', '/mrp-profile', 'mrp-profile.show', p('manufacturing.mrp.read'), mrp.profile],
    ['GET', '/mrp-suggestions', 'mrp-suggestions.index', p('manufacturing.mrp.read'), mrpSuggestions.index],
    ['POST', '/mrp-suggestions/accept', 'mrp-suggestions.accept-selected', p('manufacturing.mrp.accept'), mrpSuggestions.decide('accept')],
    ['POST', '/mrp-suggestions/ignore', 'mrp-suggestions.ignore-selected', p('manufacturing.mrp.accept'), mrpSuggestions.decide('ignore')],
    ['GET', '/mrp-suggestions/:id', 'mrp-suggestions.show', p('manufacturing.mrp.read'), mrpSuggestions.show],
    ['POST', '/mrp-suggestions/:id/accept', 'mrp-suggestions.accept', p('manufacturing.mrp.accept'), mrpSuggestions.accept],
    ['POST', '/mrp-suggestions/:id/ignore', 'mrp-suggestions.ignore', p('manufacturing.mrp.accept'), mrpSuggestions.ignore],
    ['POST', '/mrp-suggestions/:id/reopen', 'mrp-suggestions.reopen', p('manufacturing.mrp.accept'), mrpSuggestions.reopen],
    ['GET', '/operators', 'operators.index', p('manufacturing.operator.read'), operator.index],
    ['GET', '/operators/new', 'operators.new', p('manufacturing.operator.create'), operator.create],
    ['POST', '/operators', 'operators.store', p('manufacturing.operator.create'), operator.store],
    ['GET', '/operators/:id', 'operators.show', p('manufacturing.operator.read'), operator.show],
    ['POST', '/operators/:id', 'operators.update', p('manufacturing.operator.update'), operator.update],
    ['GET', '/operators/:id/delete', 'operators.delete', p('manufacturing.operator.delete'), operator.confirmDelete],
    ['POST', '/operators/:id/delete', 'operators.destroy', p('manufacturing.operator.delete'), operator.destroy],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
