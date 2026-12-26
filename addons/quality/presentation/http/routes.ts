import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as sheet from './controllers/inspection-sheet.controller.ts'
import * as goods from './controllers/ncr-goods.controller.ts'
import * as capability from './controllers/capability.controller.ts'
import * as suppliers from './controllers/supplier-quality.controller.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetNcrType } from '../../contracts/ncr-type.ts'
import * as ncrType from './controllers/ncr-type.controller.ts'
import { GetAqlTable } from '../../contracts/aql-table.ts'
import * as aqlTable from './controllers/aql-table.controller.ts'
import { GetInstrument, GetInstrumentTimeline } from '../../contracts/instrument.ts'
import * as instrument from './controllers/instrument.controller.ts'
import * as instrumentReports from './controllers/instrument-reports.controller.ts'
import { GetPlan, GetPlanTimeline } from '../../contracts/plan.ts'
import * as plan from './controllers/plan.controller.ts'
import * as planReports from './controllers/plan-reports.controller.ts'
import { GetInspection, GetInspectionTimeline } from '../../contracts/inspection.ts'
import * as inspection from './controllers/inspection.controller.ts'
import * as inspectionReports from './controllers/inspection-reports.controller.ts'
import { GetCapa, GetCapaTimeline } from '../../contracts/capa.ts'
import * as capa from './controllers/capa.controller.ts'
import * as capaReports from './controllers/capa-reports.controller.ts'
import * as capaBoard from './controllers/capa-board.controller.ts'
import { GetCapaAction, GetCapaActionTimeline } from '../../contracts/capa-action.ts'
import * as capaAction from './controllers/capa-action.controller.ts'
import * as capaActionReports from './controllers/capa-action-reports.controller.ts'
import { GetNcr, GetNcrTimeline } from '../../contracts/ncr.ts'
import * as ncr from './controllers/ncr.controller.ts'
import * as ncrReports from './controllers/ncr-reports.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'ncr-types.index': {},
  'aql-tables.index': { mine: true },
  'instruments.index': { mine: true },
  'plans.index': { mine: true },
  'inspections.index': { mine: true, open: true },
  'capas.index': { mine: true, open: true },
  'capa-actions.index': { mine: true, open: true },
  'ncrs.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'ncr-types.show': { type: 'quality.ncr-type', read: GetNcrType, edit: 'quality.ncr-type.update' },
  'aql-tables.show': { type: 'quality.aql-table', read: GetAqlTable, edit: 'quality.aql-table.update' },
  'instruments.show': { type: 'quality.instrument', read: GetInstrument, edit: 'quality.instrument.update', timeline: GetInstrumentTimeline },
  'plans.show': { type: 'quality.plan', read: GetPlan, edit: 'quality.plan.update', timeline: GetPlanTimeline },
  'inspections.show': { type: 'quality.inspection', read: GetInspection, edit: 'quality.inspection.update', timeline: GetInspectionTimeline },
  'capas.show': { type: 'quality.capa', read: GetCapa, edit: 'quality.capa.update', timeline: GetCapaTimeline },
  'capa-actions.show': { type: 'quality.capa-action', read: GetCapaAction, edit: 'quality.capa-action.update', timeline: GetCapaActionTimeline },
  'ncrs.show': { type: 'quality.ncr', read: GetNcr, edit: 'quality.ncr.update', timeline: GetNcrTimeline },
  // atlas:records
}

/** Kalite ekranları: /quality/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('quality.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('quality.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('quality.settings.manage'), settings.update],
    ['GET', '/ncr-types', 'ncr-types.index', p('quality.ncr-type.read'), ncrType.index],
    ['GET', '/ncr-types/new', 'ncr-types.new', p('quality.ncr-type.create'), ncrType.create],
    ['POST', '/ncr-types', 'ncr-types.store', p('quality.ncr-type.create'), ncrType.store],
    ['POST', '/ncr-types/defaults', 'ncr-types.defaults', p('quality.ncr-type.create'), ncrType.loadDefaults],
    ['GET', '/ncr-types/:id', 'ncr-types.show', p('quality.ncr-type.read'), ncrType.show],
    ['POST', '/ncr-types/:id', 'ncr-types.update', p('quality.ncr-type.update'), ncrType.update],
    ['GET', '/ncr-types/:id/delete', 'ncr-types.delete', p('quality.ncr-type.delete'), ncrType.confirmDelete],
    ['POST', '/ncr-types/:id/delete', 'ncr-types.destroy', p('quality.ncr-type.delete'), ncrType.destroy],
    ['GET', '/aql-tables', 'aql-tables.index', p('quality.aql-table.read'), aqlTable.index],
    ['GET', '/aql-tables/new', 'aql-tables.new', p('quality.aql-table.create'), aqlTable.create],
    ['POST', '/aql-tables', 'aql-tables.store', p('quality.aql-table.create'), aqlTable.store],
    ['POST', '/aql-tables/defaults', 'aql-tables.defaults', p('quality.aql-table.create'), aqlTable.loadDefaults],
    ['GET', '/aql-tables/:id', 'aql-tables.show', p('quality.aql-table.read'), aqlTable.show],
    ['POST', '/aql-tables/:id', 'aql-tables.update', p('quality.aql-table.update'), aqlTable.update],
    ['GET', '/aql-tables/:id/delete', 'aql-tables.delete', p('quality.aql-table.delete'), aqlTable.confirmDelete],
    ['POST', '/aql-tables/:id/delete', 'aql-tables.destroy', p('quality.aql-table.delete'), aqlTable.destroy],
    ['GET', '/instruments', 'instruments.index', p('quality.instrument.read'), instrument.index],
    ['GET', '/instruments/new', 'instruments.new', p('quality.instrument.create'), instrument.create],
    ['GET', '/instruments/export', 'instruments.export', p('quality.instrument.export'), instrumentReports.exportAll],
    ['POST', '/instruments', 'instruments.store', p('quality.instrument.create'), instrument.store],
    ['GET', '/instruments/:id', 'instruments.show', p('quality.instrument.read'), instrument.show],
    ['POST', '/instruments/:id', 'instruments.update', p('quality.instrument.update'), instrument.update],
    ['GET', '/instruments/:id/delete', 'instruments.delete', p('quality.instrument.delete'), instrument.confirmDelete],
    ['POST', '/instruments/:id/delete', 'instruments.destroy', p('quality.instrument.delete'), instrument.destroy],
    ['GET', '/plans', 'plans.index', p('quality.plan.read'), plan.index],
    ['GET', '/plans/new', 'plans.new', p('quality.plan.create'), plan.create],
    ['GET', '/plans/export', 'plans.export', p('quality.plan.export'), planReports.exportAll],
    ['POST', '/plans', 'plans.store', p('quality.plan.create'), plan.store],
    ['GET', '/plans/:id', 'plans.show', p('quality.plan.read'), plan.show],
    ['POST', '/plans/:id', 'plans.update', p('quality.plan.update'), plan.update],
    ['GET', '/plans/:id/delete', 'plans.delete', p('quality.plan.delete'), plan.confirmDelete],
    ['POST', '/plans/:id/delete', 'plans.destroy', p('quality.plan.delete'), plan.destroy],
    ['GET', '/inspections', 'inspections.index', p('quality.inspection.read'), inspection.index],
    ['GET', '/inspections/new', 'inspections.new', p('quality.inspection.create'), inspection.create],
    ['GET', '/inspections/export', 'inspections.export', p('quality.inspection.export'), inspectionReports.exportAll],
    ['GET', '/inspections/reports/summary', 'inspections.report-summary', p('quality.inspection.report'), inspectionReports.report('summary')],
    ['GET', '/inspections/reports/summary/export', 'inspections.report-summary-export', p('quality.inspection.export'), inspectionReports.exportReport('summary')],
    ['GET', '/inspections/reports/capability', 'inspections.capability', p('quality.inspection.report'), capability.show],
    ['GET', '/inspections/reports/capability/export', 'inspections.capability-export', p('quality.inspection.export'), capability.exportCsv],
    ['GET', '/inspections/reports/suppliers', 'inspections.suppliers', p('quality.inspection.report'), suppliers.show],
    ['GET', '/inspections/reports/suppliers/export', 'inspections.suppliers-export', p('quality.inspection.export'), suppliers.exportCsv],
    ['POST', '/inspections', 'inspections.store', p('quality.inspection.create'), inspection.store],
    ['GET', '/inspections/:id', 'inspections.show', p('quality.inspection.read'), inspection.show],
    ['POST', '/inspections/:id', 'inspections.update', p('quality.inspection.update'), inspection.update],
    ['GET', '/inspections/:id/delete', 'inspections.delete', p('quality.inspection.delete'), inspection.confirmDelete],
    ['POST', '/inspections/:id/delete', 'inspections.destroy', p('quality.inspection.delete'), inspection.destroy],
    ['POST', '/inspections/:id/start', 'inspections.start', p('quality.inspection.start'), inspection.act('start')],
    ['POST', '/inspections/:id/accept', 'inspections.accept', p('quality.inspection.accept'), inspection.act('accept')],
    ['POST', '/inspections/:id/deviate', 'inspections.deviate', p('quality.inspection.deviate'), inspection.act('deviate')],
    ['POST', '/inspections/:id/reject', 'inspections.reject', p('quality.inspection.reject'), inspection.act('reject')],
    ['POST', '/inspections/:id/cancel', 'inspections.cancel', p('quality.inspection.cancel'), inspection.act('cancel')],
    ['GET', '/capas', 'capas.index', p('quality.capa.read'), capa.index],
    ['GET', '/capas/new', 'capas.new', p('quality.capa.create'), capa.create],
    ['GET', '/capas/export', 'capas.export', p('quality.capa.export'), capaReports.exportAll],
    ['GET', '/capas/reports/summary', 'capas.report-summary', p('quality.capa.report'), capaReports.report('summary')],
    ['GET', '/capas/reports/summary/export', 'capas.report-summary-export', p('quality.capa.export'), capaReports.exportReport('summary')],
    ['GET', '/capas/board', 'capas.board', p('quality.capa.read'), capaBoard.board],
    ['POST', '/capas', 'capas.store', p('quality.capa.create'), capa.store],
    ['GET', '/capas/:id', 'capas.show', p('quality.capa.read'), capa.show],
    ['POST', '/capas/:id', 'capas.update', p('quality.capa.update'), capa.update],
    ['GET', '/capas/:id/delete', 'capas.delete', p('quality.capa.delete'), capa.confirmDelete],
    ['POST', '/capas/:id/delete', 'capas.destroy', p('quality.capa.delete'), capa.destroy],
    ['POST', '/capas/:id/analyze', 'capas.analyze', p('quality.capa.analyze'), capa.act('analyze')],
    ['POST', '/capas/:id/act', 'capas.act', p('quality.capa.act'), capa.act('act')],
    ['POST', '/capas/:id/verify', 'capas.verify', p('quality.capa.verify'), capa.act('verify')],
    ['POST', '/capas/:id/close', 'capas.close', p('quality.capa.close'), capa.act('close')],
    ['POST', '/capas/:id/reopen', 'capas.reopen', p('quality.capa.reopen'), capa.act('reopen')],
    ['POST', '/capas/:id/move', 'capas.move', p('quality.capa.read'), capaBoard.move],
    ['GET', '/capa-actions', 'capa-actions.index', p('quality.capa-action.read'), capaAction.index],
    ['GET', '/capa-actions/new', 'capa-actions.new', p('quality.capa-action.create'), capaAction.create],
    ['GET', '/capa-actions/export', 'capa-actions.export', p('quality.capa-action.export'), capaActionReports.exportAll],
    ['POST', '/capa-actions', 'capa-actions.store', p('quality.capa-action.create'), capaAction.store],
    ['GET', '/capa-actions/:id', 'capa-actions.show', p('quality.capa-action.read'), capaAction.show],
    ['POST', '/capa-actions/:id', 'capa-actions.update', p('quality.capa-action.update'), capaAction.update],
    ['GET', '/capa-actions/:id/delete', 'capa-actions.delete', p('quality.capa-action.delete'), capaAction.confirmDelete],
    ['POST', '/capa-actions/:id/delete', 'capa-actions.destroy', p('quality.capa-action.delete'), capaAction.destroy],
    ['POST', '/capa-actions/:id/complete', 'capa-actions.complete', p('quality.capa-action.complete'), capaAction.act('complete')],
    ['POST', '/capa-actions/:id/reopen', 'capa-actions.reopen', p('quality.capa-action.reopen'), capaAction.act('reopen')],
    ['GET', '/ncrs', 'ncrs.index', p('quality.ncr.read'), ncr.index],
    ['GET', '/ncrs/new', 'ncrs.new', p('quality.ncr.create'), ncr.create],
    ['GET', '/ncrs/export', 'ncrs.export', p('quality.ncr.export'), ncrReports.exportAll],
    ['GET', '/ncrs/reports/summary', 'ncrs.report-summary', p('quality.ncr.report'), ncrReports.report('summary')],
    ['GET', '/ncrs/reports/summary/export', 'ncrs.report-summary-export', p('quality.ncr.export'), ncrReports.exportReport('summary')],
    ['POST', '/ncrs', 'ncrs.store', p('quality.ncr.create'), ncr.store],
    ['GET', '/ncrs/:id', 'ncrs.show', p('quality.ncr.read'), ncr.show],
    ['POST', '/ncrs/:id', 'ncrs.update', p('quality.ncr.update'), ncr.update],
    ['GET', '/ncrs/:id/delete', 'ncrs.delete', p('quality.ncr.delete'), ncr.confirmDelete],
    ['POST', '/ncrs/:id/delete', 'ncrs.destroy', p('quality.ncr.delete'), ncr.destroy],
    ['POST', '/ncrs/:id/review', 'ncrs.review', p('quality.ncr.review'), ncr.act('review')],
    ['POST', '/ncrs/:id/disposition', 'ncrs.disposition', p('quality.ncr.disposition'), ncr.act('disposition')],
    ['POST', '/ncrs/:id/close', 'ncrs.close', p('quality.ncr.close'), ncr.act('close')],
    ['GET', '/inspections/:id/print', 'inspections.print', p('quality.inspection.read'), sheet.print],
    ['POST', '/inspections/:id/results', 'inspections.results', p('quality.inspection.update'), sheet.saveResults],
    ['POST', '/inspections/:id/hold', 'inspections.hold', p('quality.inspection.update'), sheet.hold],
    ['POST', '/ncrs/:id/hold', 'ncrs.hold', p('quality.ncr.disposition'), goods.hold],
    ['POST', '/ncrs/:id/capa', 'ncrs.capa', p('quality.capa.create'), goods.openCapa],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
