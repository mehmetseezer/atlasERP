import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetParameter, GetParameterTimeline } from '../../contracts/parameter.ts'
import * as parameter from './controllers/parameter.controller.ts'
import { GetItem } from '../../contracts/item.ts'
import * as item from './controllers/item.controller.ts'
import { GetIncentive, GetIncentiveTimeline } from '../../contracts/incentive.ts'
import * as incentive from './controllers/incentive.controller.ts'
import { GetContract, GetContractTimeline } from '../../contracts/contract.ts'
import * as contract from './controllers/contract.controller.ts'
import * as contractReports from './controllers/contract-reports.controller.ts'
import { GetPeriod, GetPeriodTimeline } from '../../contracts/period.ts'
import * as period from './controllers/period.controller.ts'
import { GetTimesheet, GetTimesheetTimeline } from '../../contracts/timesheet.ts'
import * as timesheet from './controllers/timesheet.controller.ts'
import { GetAdjustment, GetAdjustmentTimeline } from '../../contracts/adjustment.ts'
import * as adjustment from './controllers/adjustment.controller.ts'
import * as adjustmentReports from './controllers/adjustment-reports.controller.ts'
import { GetAdvance, GetAdvanceTimeline } from '../../contracts/advance.ts'
import * as advance from './controllers/advance.controller.ts'
import * as advanceReports from './controllers/advance-reports.controller.ts'
import { GetGarnishment, GetGarnishmentTimeline } from '../../contracts/garnishment.ts'
import * as garnishment from './controllers/garnishment.controller.ts'
import { GetTermination, GetTerminationTimeline } from '../../contracts/termination.ts'
import * as termination from './controllers/termination.controller.ts'
import * as slips from './controllers/slips.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import { GetSeveranceProvision } from '../../contracts/severance-provision.ts'
import * as provisions from './controllers/severance-provisions.controller.ts'
import { GetRetroRun } from '../../contracts/retro-run.ts'
import * as retroRuns from './controllers/retro-runs.controller.ts'
import * as monthly from './controllers/monthly.controller.ts'
import * as wages from './controllers/wages.controller.ts'
import * as recurring from './controllers/recurring.controller.ts'
import * as mySlips from './controllers/my-slips.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'parameters.index': { mine: true },
  'items.index': {},
  'incentives.index': { mine: true },
  'contracts.index': { mine: true },
  'periods.index': { mine: true, open: true },
  'timesheets.index': { mine: true },
  'adjustments.index': { mine: true },
  'advances.index': { mine: true },
  'garnishments.index': { mine: true },
  'terminations.index': { mine: true, open: true },
  'severance-provisions.index': { mine: true, open: true },
  'retro-runs.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'parameters.show': { type: 'payroll.parameter', read: GetParameter, edit: 'payroll.parameter.update', timeline: GetParameterTimeline },
  'items.show': { type: 'payroll.item', read: GetItem, edit: 'payroll.item.update' },
  'incentives.show': { type: 'payroll.incentive', read: GetIncentive, edit: 'payroll.incentive.update', timeline: GetIncentiveTimeline },
  'contracts.show': { type: 'payroll.contract', read: GetContract, edit: 'payroll.contract.update', timeline: GetContractTimeline },
  'periods.show': { type: 'payroll.period', read: GetPeriod, edit: 'payroll.period.update', timeline: GetPeriodTimeline },
  'timesheets.show': { type: 'payroll.timesheet', read: GetTimesheet, edit: 'payroll.timesheet.update', timeline: GetTimesheetTimeline },
  'adjustments.show': { type: 'payroll.adjustment', read: GetAdjustment, edit: 'payroll.adjustment.update', timeline: GetAdjustmentTimeline },
  'advances.show': { type: 'payroll.advance', read: GetAdvance, edit: 'payroll.advance.update', timeline: GetAdvanceTimeline },
  'garnishments.show': { type: 'payroll.garnishment', read: GetGarnishment, edit: 'payroll.garnishment.update', timeline: GetGarnishmentTimeline },
  'terminations.show': { type: 'payroll.termination', read: GetTermination, edit: 'payroll.termination.update', timeline: GetTerminationTimeline },
  'severance-provisions.show': { type: 'payroll.severance-provision', read: GetSeveranceProvision, edit: 'payroll.severance-provision.manage' },
  'retro-runs.show': { type: 'payroll.retro-run', read: GetRetroRun, edit: 'payroll.retro-run.manage' },
  // atlas:records
}

/** Bordro ekranları: /payroll/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('payroll.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('payroll.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('payroll.settings.manage'), settings.update],
    ['GET', '/parameters', 'parameters.index', p('payroll.parameter.read'), parameter.index],
    ['GET', '/parameters/new', 'parameters.new', p('payroll.parameter.create'), parameter.create],
    ['POST', '/parameters', 'parameters.store', p('payroll.parameter.create'), parameter.store],
    ['POST', '/parameters/pack', 'parameters.pack', p('payroll.parameter.create'), parameter.loadPack],
    ['GET', '/parameters/:id', 'parameters.show', p('payroll.parameter.read'), parameter.show],
    ['POST', '/parameters/:id', 'parameters.update', p('payroll.parameter.update'), parameter.update],
    ['GET', '/parameters/:id/delete', 'parameters.delete', p('payroll.parameter.delete'), parameter.confirmDelete],
    ['POST', '/parameters/:id/delete', 'parameters.destroy', p('payroll.parameter.delete'), parameter.destroy],
    ['GET', '/items', 'items.index', p('payroll.item.read'), item.index],
    ['GET', '/items/new', 'items.new', p('payroll.item.create'), item.create],
    ['POST', '/items', 'items.store', p('payroll.item.create'), item.store],
    ['POST', '/items/defaults', 'items.defaults', p('payroll.item.create'), item.loadDefaults],
    ['GET', '/items/:id', 'items.show', p('payroll.item.read'), item.show],
    ['POST', '/items/:id', 'items.update', p('payroll.item.update'), item.update],
    ['GET', '/items/:id/delete', 'items.delete', p('payroll.item.delete'), item.confirmDelete],
    ['POST', '/items/:id/delete', 'items.destroy', p('payroll.item.delete'), item.destroy],
    ['GET', '/incentives', 'incentives.index', p('payroll.incentive.read'), incentive.index],
    ['GET', '/incentives/new', 'incentives.new', p('payroll.incentive.create'), incentive.create],
    ['POST', '/incentives', 'incentives.store', p('payroll.incentive.create'), incentive.store],
    ['GET', '/incentives/:id', 'incentives.show', p('payroll.incentive.read'), incentive.show],
    ['POST', '/incentives/:id', 'incentives.update', p('payroll.incentive.update'), incentive.update],
    ['GET', '/incentives/:id/delete', 'incentives.delete', p('payroll.incentive.delete'), incentive.confirmDelete],
    ['POST', '/incentives/:id/delete', 'incentives.destroy', p('payroll.incentive.delete'), incentive.destroy],
    ['GET', '/contracts', 'contracts.index', p('payroll.contract.read'), contract.index],
    ['GET', '/contracts/new', 'contracts.new', p('payroll.contract.create'), contract.create],
    ['GET', '/contracts/export', 'contracts.export', p('payroll.contract.export'), contractReports.exportAll],
    ['GET', '/contracts/raise', 'contracts.raise', p('payroll.contract.bulk'), wages.raise],
    ['POST', '/contracts/raise', 'contracts.apply-raise', p('payroll.contract.bulk'), wages.applyRaise],
    ['GET', '/contracts/import', 'contracts.import', p('payroll.contract.bulk'), wages.importForm],
    ['POST', '/contracts/import', 'contracts.run-import', p('payroll.contract.bulk'), wages.runImport],
    ['POST', '/contracts', 'contracts.store', p('payroll.contract.create'), contract.store],
    ['GET', '/contracts/:id', 'contracts.show', p('payroll.contract.read'), contract.show],
    ['POST', '/contracts/:id', 'contracts.update', p('payroll.contract.update'), contract.update],
    ['GET', '/contracts/:id/delete', 'contracts.delete', p('payroll.contract.delete'), contract.confirmDelete],
    ['POST', '/contracts/:id/delete', 'contracts.destroy', p('payroll.contract.delete'), contract.destroy],
    ['GET', '/periods', 'periods.index', p('payroll.period.read'), period.index],
    ['GET', '/periods/new', 'periods.new', p('payroll.period.create'), period.create],
    ['POST', '/periods', 'periods.store', p('payroll.period.create'), period.store],
    ['GET', '/periods/:id', 'periods.show', p('payroll.period.read'), period.show],
    ['POST', '/periods/:id', 'periods.update', p('payroll.period.update'), period.update],
    ['GET', '/periods/:id/delete', 'periods.delete', p('payroll.period.delete'), period.confirmDelete],
    ['POST', '/periods/:id/delete', 'periods.destroy', p('payroll.period.delete'), period.destroy],
    ['POST', '/periods/:id/calculate', 'periods.calculate', p('payroll.period.calculate'), period.act('calculate')],
    ['POST', '/periods/:id/reopen', 'periods.reopen', p('payroll.period.reopen'), period.act('reopen')],
    ['POST', '/periods/:id/approve', 'periods.approve', p('payroll.period.approve'), period.act('approve')],
    ['POST', '/periods/:id/post', 'periods.post', p('payroll.period.post'), period.act('post')],
    ['POST', '/periods/:id/reverse', 'periods.reverse', p('payroll.period.reverse'), period.act('reverse')],
    ['GET', '/timesheets', 'timesheets.index', p('payroll.timesheet.read'), timesheet.index],
    ['GET', '/timesheets/new', 'timesheets.new', p('payroll.timesheet.create'), timesheet.create],
    ['POST', '/timesheets', 'timesheets.store', p('payroll.timesheet.create'), timesheet.store],
    ['GET', '/timesheets/:id', 'timesheets.show', p('payroll.timesheet.read'), timesheet.show],
    ['POST', '/timesheets/:id', 'timesheets.update', p('payroll.timesheet.update'), timesheet.update],
    ['GET', '/timesheets/:id/delete', 'timesheets.delete', p('payroll.timesheet.delete'), timesheet.confirmDelete],
    ['POST', '/timesheets/:id/delete', 'timesheets.destroy', p('payroll.timesheet.delete'), timesheet.destroy],
    ['GET', '/adjustments', 'adjustments.index', p('payroll.adjustment.read'), adjustment.index],
    ['GET', '/adjustments/new', 'adjustments.new', p('payroll.adjustment.create'), adjustment.create],
    ['GET', '/adjustments/export', 'adjustments.export', p('payroll.adjustment.export'), adjustmentReports.exportAll],
    ['POST', '/adjustments', 'adjustments.store', p('payroll.adjustment.create'), adjustment.store],
    ['GET', '/adjustments/:id', 'adjustments.show', p('payroll.adjustment.read'), adjustment.show],
    ['POST', '/adjustments/:id', 'adjustments.update', p('payroll.adjustment.update'), adjustment.update],
    ['GET', '/adjustments/:id/delete', 'adjustments.delete', p('payroll.adjustment.delete'), adjustment.confirmDelete],
    ['POST', '/adjustments/:id/delete', 'adjustments.destroy', p('payroll.adjustment.delete'), adjustment.destroy],
    ['GET', '/advances', 'advances.index', p('payroll.advance.read'), advance.index],
    ['GET', '/advances/new', 'advances.new', p('payroll.advance.create'), advance.create],
    ['GET', '/advances/export', 'advances.export', p('payroll.advance.export'), advanceReports.exportAll],
    ['POST', '/advances', 'advances.store', p('payroll.advance.create'), advance.store],
    ['GET', '/advances/:id', 'advances.show', p('payroll.advance.read'), advance.show],
    ['POST', '/advances/:id', 'advances.update', p('payroll.advance.update'), advance.update],
    ['GET', '/advances/:id/delete', 'advances.delete', p('payroll.advance.delete'), advance.confirmDelete],
    ['POST', '/advances/:id/delete', 'advances.destroy', p('payroll.advance.delete'), advance.destroy],
    ['GET', '/garnishments', 'garnishments.index', p('payroll.garnishment.read'), garnishment.index],
    ['GET', '/garnishments/new', 'garnishments.new', p('payroll.garnishment.create'), garnishment.create],
    ['POST', '/garnishments', 'garnishments.store', p('payroll.garnishment.create'), garnishment.store],
    ['GET', '/garnishments/:id', 'garnishments.show', p('payroll.garnishment.read'), garnishment.show],
    ['POST', '/garnishments/:id', 'garnishments.update', p('payroll.garnishment.update'), garnishment.update],
    ['GET', '/garnishments/:id/delete', 'garnishments.delete', p('payroll.garnishment.delete'), garnishment.confirmDelete],
    ['POST', '/garnishments/:id/delete', 'garnishments.destroy', p('payroll.garnishment.delete'), garnishment.destroy],
    ['GET', '/terminations', 'terminations.index', p('payroll.termination.read'), termination.index],
    ['GET', '/terminations/new', 'terminations.new', p('payroll.termination.create'), termination.create],
    ['POST', '/terminations', 'terminations.store', p('payroll.termination.create'), termination.store],
    ['GET', '/terminations/:id', 'terminations.show', p('payroll.termination.read'), termination.show],
    ['POST', '/terminations/:id', 'terminations.update', p('payroll.termination.update'), termination.update],
    ['GET', '/terminations/:id/delete', 'terminations.delete', p('payroll.termination.delete'), termination.confirmDelete],
    ['POST', '/terminations/:id/delete', 'terminations.destroy', p('payroll.termination.delete'), termination.destroy],
    ['GET', '/terminations/:id/release', 'terminations.release', p('payroll.termination.read'), termination.release],
    ['POST', '/terminations/:id/approve', 'terminations.approve', p('payroll.termination.approve'), termination.act('approve')],
    ['POST', '/terminations/:id/reverse', 'terminations.reverse', p('payroll.termination.reverse'), termination.act('reverse')],
    ['POST', '/periods/:id/fill', 'periods.fill', p('payroll.timesheet.update'), slips.fill],
    ['GET', '/periods/:id/slips', 'slips.print-all', p('payroll.period.read'), slips.printAll],
    ['GET', '/slips/:id', 'slips.print', p('payroll.period.read'), slips.print],
    ['GET', '/reports', 'reports.index', p('payroll.report.read'), reports.index],
    ['GET', '/reports/payments', 'reports.payments', p('payroll.report.read'), reports.payments],
    ['GET', '/reports/export', 'reports.export', p('payroll.report.read'), reports.exportCsv],
    ['POST', '/reports/bank-file', 'reports.bank-file', p('payroll.payment.export'), reports.bankFile],
    ['GET', '/severance-provisions', 'severance-provisions.index', p('payroll.severance-provision.read'), provisions.index],
    ['GET', '/severance-provisions/new', 'severance-provisions.new', p('payroll.severance-provision.manage'), provisions.create],
    ['POST', '/severance-provisions', 'severance-provisions.store', p('payroll.severance-provision.manage'), provisions.store],
    ['GET', '/severance-provisions/:id', 'severance-provisions.show', p('payroll.severance-provision.read'), provisions.show],
    ['POST', '/severance-provisions/:id', 'severance-provisions.update', p('payroll.severance-provision.manage'), provisions.update],
    ['POST', '/severance-provisions/:id/delete', 'severance-provisions.destroy', p('payroll.severance-provision.manage'), provisions.destroy],
    ['POST', '/severance-provisions/:id/post', 'severance-provisions.post', p('payroll.severance-provision.post'), provisions.post],
    ['POST', '/severance-provisions/:id/reverse', 'severance-provisions.reverse', p('payroll.severance-provision.post'), provisions.reverse],
    ['GET', '/retro-runs', 'retro-runs.index', p('payroll.retro-run.read'), retroRuns.index],
    ['GET', '/retro-runs/new', 'retro-runs.new', p('payroll.retro-run.manage'), retroRuns.create],
    ['POST', '/retro-runs', 'retro-runs.store', p('payroll.retro-run.manage'), retroRuns.store],
    ['GET', '/retro-runs/:id', 'retro-runs.show', p('payroll.retro-run.read'), retroRuns.show],
    ['POST', '/retro-runs/:id', 'retro-runs.update', p('payroll.retro-run.manage'), retroRuns.update],
    ['POST', '/retro-runs/:id/delete', 'retro-runs.destroy', p('payroll.retro-run.manage'), retroRuns.destroy],
    ['POST', '/retro-runs/:id/people/:employeeId/delete', 'retro-runs.remove-person', p('payroll.retro-run.manage'), retroRuns.removePerson],
    ['POST', '/retro-runs/:id/approve', 'retro-runs.approve', p('payroll.retro-run.approve'), retroRuns.act('approve')],
    ['POST', '/retro-runs/:id/reopen', 'retro-runs.reopen', p('payroll.retro-run.approve'), retroRuns.act('reopen')],
    ['GET', '/calculator', 'calculator.show', p('payroll.contract.read'), wages.calculator],
    ['GET', '/periods/:id/entries', 'periods.entries', p('payroll.timesheet.read'), monthly.entries],
    ['POST', '/periods/:id/entries', 'periods.save-entries', p('payroll.timesheet.update'), monthly.saveEntries],
    ['GET', '/periods/:id/entries/import', 'periods.import-entries', p('payroll.adjustment.create'), monthly.importForm],
    ['POST', '/periods/:id/entries/import', 'periods.run-import', p('payroll.adjustment.create'), monthly.runImport],
    ['GET', '/periods/:id/review', 'periods.review', p('payroll.period.read'), monthly.review],
    ['GET', '/periods/:id/delivery', 'periods.delivery', p('payroll.slip.send'), monthly.delivery],
    ['POST', '/periods/:id/delivery', 'periods.send-slips', p('payroll.slip.send'), monthly.sendSlips],
    ['GET', '/recurring-items', 'recurring-items.index', p('payroll.recurring-item.read'), recurring.index],
    ['GET', '/recurring-items/new', 'recurring-items.new', p('payroll.recurring-item.manage'), recurring.create],
    ['POST', '/recurring-items', 'recurring-items.store', p('payroll.recurring-item.manage'), recurring.store],
    ['GET', '/recurring-items/:id', 'recurring-items.edit', p('payroll.recurring-item.manage'), recurring.edit],
    ['POST', '/recurring-items/:id', 'recurring-items.update', p('payroll.recurring-item.manage'), recurring.update],
    ['POST', '/recurring-items/:id/delete', 'recurring-items.destroy', p('payroll.recurring-item.manage'), recurring.destroy],
    ['GET', '/my-slips', 'my-slips.index', p('payroll.my-slip.read'), mySlips.index],
    ['GET', '/my-slips/:id', 'my-slips.open', p('payroll.my-slip.read'), mySlips.open],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
