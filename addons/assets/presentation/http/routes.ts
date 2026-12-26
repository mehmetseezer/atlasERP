import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as assetClass from './controllers/asset-class.controller.ts'
import * as location from './controllers/location.controller.ts'
import * as asset from './controllers/asset.controller.ts'
import * as assetReports from './controllers/asset-reports.controller.ts'
import * as depreciationRun from './controllers/depreciation-run.controller.ts'
import * as disposal from './controllers/disposal.controller.ts'
import * as disposalReports from './controllers/disposal-reports.controller.ts'
import * as pendingAcquisition from './controllers/pending-acquisition.controller.ts'
import * as countLines from './controllers/count-lines.controller.ts'
import * as labels from './controllers/labels.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as overviewPage from './pages/overview.page.ts'
import { GetAssetClass } from '../../contracts/asset-class.ts'
import { GetLocation } from '../../contracts/location.ts'
import { GetAsset, GetAssetTimeline } from '../../contracts/asset.ts'
import { GetDepreciationRun, GetDepreciationRunTimeline } from '../../contracts/depreciation-run.ts'
import { GetDisposal, GetDisposalTimeline } from '../../contracts/disposal.ts'
import { GetPendingAcquisition, GetPendingAcquisitionTimeline } from '../../contracts/pending-acquisition.ts'
import { GetImprovement, GetImprovementTimeline } from '../../contracts/improvement.ts'
import * as improvement from './controllers/improvement.controller.ts'
import * as improvementReports from './controllers/improvement-reports.controller.ts'
import { GetRevaluation, GetRevaluationTimeline } from '../../contracts/revaluation.ts'
import * as revaluation from './controllers/revaluation.controller.ts'
import { GetTransfer, GetTransferTimeline } from '../../contracts/transfer.ts'
import * as transfer from './controllers/transfer.controller.ts'
import { GetCount, GetCountTimeline } from '../../contracts/count.ts'
import * as count from './controllers/count.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'classes.index': {},
  'locations.index': {},
  'assets.index': { mine: true, open: true },
  'depreciation-runs.index': { open: true },
  'disposals.index': { mine: true, open: true },
  'pending-acquisitions.index': { open: true },
  'improvements.index': { mine: true, open: true },
  'revaluations.index': { mine: true, open: true },
  'transfers.index': { mine: true, open: true },
  'counts.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'classes.show': { type: 'assets.asset-class', read: GetAssetClass, edit: 'assets.asset-class.update' },
  'locations.show': { type: 'assets.location', read: GetLocation, edit: 'assets.location.update' },
  'assets.show': { type: 'assets.asset', read: GetAsset, edit: 'assets.asset.update', timeline: GetAssetTimeline },
  'depreciation-runs.show': { type: 'assets.depreciation-run', read: GetDepreciationRun, edit: 'assets.depreciation-run.update', timeline: GetDepreciationRunTimeline },
  'disposals.show': { type: 'assets.disposal', read: GetDisposal, edit: 'assets.disposal.update', timeline: GetDisposalTimeline },
  'pending-acquisitions.show': { type: 'assets.pending-acquisition', read: GetPendingAcquisition, edit: 'assets.pending-acquisition.card', timeline: GetPendingAcquisitionTimeline },
  'improvements.show': { type: 'assets.improvement', read: GetImprovement, edit: 'assets.improvement.update', timeline: GetImprovementTimeline },
  'revaluations.show': { type: 'assets.revaluation', read: GetRevaluation, edit: 'assets.revaluation.update', timeline: GetRevaluationTimeline },
  'transfers.show': { type: 'assets.transfer', read: GetTransfer, edit: 'assets.transfer.update', timeline: GetTransferTimeline },
  'counts.show': { type: 'assets.count', read: GetCount, edit: 'assets.count.update', timeline: GetCountTimeline },
  // atlas:records
}

/** Sabit kıymetler ekranları: /assets/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('assets.workspace.read'), workspace.index],
    ['GET', '/classes', 'classes.index', p('assets.asset-class.read'), assetClass.index],
    ['GET', '/classes/new', 'classes.new', p('assets.asset-class.create'), assetClass.create],
    ['POST', '/classes', 'classes.store', p('assets.asset-class.create'), assetClass.store],
    ['POST', '/classes/defaults', 'classes.defaults', p('assets.asset-class.create'), assetClass.loadDefaults],
    ['GET', '/classes/:id', 'classes.show', p('assets.asset-class.read'), assetClass.show],
    ['POST', '/classes/:id', 'classes.update', p('assets.asset-class.update'), assetClass.update],
    ['GET', '/classes/:id/delete', 'classes.delete', p('assets.asset-class.delete'), assetClass.confirmDelete],
    ['POST', '/classes/:id/delete', 'classes.destroy', p('assets.asset-class.delete'), assetClass.destroy],
    ['GET', '/locations', 'locations.index', p('assets.location.read'), location.index],
    ['GET', '/locations/new', 'locations.new', p('assets.location.create'), location.create],
    ['POST', '/locations', 'locations.store', p('assets.location.create'), location.store],
    ['GET', '/locations/:id', 'locations.show', p('assets.location.read'), location.show],
    ['POST', '/locations/:id', 'locations.update', p('assets.location.update'), location.update],
    ['GET', '/locations/:id/delete', 'locations.delete', p('assets.location.delete'), location.confirmDelete],
    ['POST', '/locations/:id/delete', 'locations.destroy', p('assets.location.delete'), location.destroy],
    ['GET', '/assets', 'assets.index', p('assets.asset.read'), asset.index],
    ['GET', '/assets/new', 'assets.new', p('assets.asset.create'), asset.create],
    ['GET', '/assets/labels', 'assets.labels', p('assets.asset.read'), labels.print],
    ['GET', '/assets/export', 'assets.export', p('assets.asset.export'), assetReports.exportAll],
    ['GET', '/assets/reports/list', 'assets.report-list', p('assets.asset.report'), assetReports.report('list')],
    ['GET', '/assets/reports/list/export', 'assets.report-list-export', p('assets.asset.export'), assetReports.exportReport('list')],
    ['POST', '/assets', 'assets.store', p('assets.asset.create'), asset.store],
    ['GET', '/assets/:id', 'assets.show', p('assets.asset.read'), asset.show],
    ['POST', '/assets/:id', 'assets.update', p('assets.asset.update'), asset.update],
    ['GET', '/assets/:id/delete', 'assets.delete', p('assets.asset.delete'), asset.confirmDelete],
    ['POST', '/assets/:id/delete', 'assets.destroy', p('assets.asset.delete'), asset.destroy],
    ['POST', '/assets/:id/commission', 'assets.commission', p('assets.asset.commission'), asset.act('commission')],
    ['GET', '/depreciation-runs', 'depreciation-runs.index', p('assets.depreciation-run.read'), depreciationRun.index],
    ['GET', '/depreciation-runs/new', 'depreciation-runs.new', p('assets.depreciation-run.create'), depreciationRun.create],
    ['POST', '/depreciation-runs', 'depreciation-runs.store', p('assets.depreciation-run.create'), depreciationRun.store],
    ['GET', '/depreciation-runs/:id', 'depreciation-runs.show', p('assets.depreciation-run.read'), depreciationRun.show],
    ['POST', '/depreciation-runs/:id', 'depreciation-runs.update', p('assets.depreciation-run.update'), depreciationRun.update],
    ['GET', '/depreciation-runs/:id/delete', 'depreciation-runs.delete', p('assets.depreciation-run.delete'), depreciationRun.confirmDelete],
    ['POST', '/depreciation-runs/:id/delete', 'depreciation-runs.destroy', p('assets.depreciation-run.delete'), depreciationRun.destroy],
    ['POST', '/depreciation-runs/:id/post', 'depreciation-runs.post', p('assets.depreciation-run.post'), depreciationRun.act('post')],
    ['GET', '/disposals', 'disposals.index', p('assets.disposal.read'), disposal.index],
    ['GET', '/disposals/new', 'disposals.new', p('assets.disposal.create'), disposal.create],
    ['GET', '/disposals/export', 'disposals.export', p('assets.disposal.export'), disposalReports.exportAll],
    ['GET', '/disposals/reports/summary', 'disposals.report-summary', p('assets.disposal.report'), disposalReports.report('summary')],
    ['GET', '/disposals/reports/summary/export', 'disposals.report-summary-export', p('assets.disposal.export'), disposalReports.exportReport('summary')],
    ['POST', '/disposals', 'disposals.store', p('assets.disposal.create'), disposal.store],
    ['GET', '/disposals/:id', 'disposals.show', p('assets.disposal.read'), disposal.show],
    ['POST', '/disposals/:id', 'disposals.update', p('assets.disposal.update'), disposal.update],
    ['GET', '/disposals/:id/delete', 'disposals.delete', p('assets.disposal.delete'), disposal.confirmDelete],
    ['POST', '/disposals/:id/delete', 'disposals.destroy', p('assets.disposal.delete'), disposal.destroy],
    ['POST', '/disposals/:id/complete', 'disposals.complete', p('assets.disposal.complete'), disposal.act('complete')],
    ['GET', '/pending-acquisitions', 'pending-acquisitions.index', p('assets.pending-acquisition.read'), pendingAcquisition.index],
    ['GET', '/pending-acquisitions/:id', 'pending-acquisitions.show', p('assets.pending-acquisition.read'), pendingAcquisition.show],
    ['POST', '/pending-acquisitions/:id/card', 'pending-acquisitions.card', p('assets.pending-acquisition.card'), pendingAcquisition.card],
    ['POST', '/pending-acquisitions/:id/ignore', 'pending-acquisitions.ignore', p('assets.pending-acquisition.ignore'), pendingAcquisition.act('ignore')],
    ['POST', '/pending-acquisitions/:id/restore', 'pending-acquisitions.restore', p('assets.pending-acquisition.restore'), pendingAcquisition.act('restore')],
    ['GET', '/settings', 'settings.show', p('assets.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('assets.settings.manage'), settings.update],
    ['GET', '/pages/overview', 'pages.overview', p('assets.overview-page.read'), overviewPage.show],
    ['GET', '/improvements', 'improvements.index', p('assets.improvement.read'), improvement.index],
    ['GET', '/improvements/new', 'improvements.new', p('assets.improvement.create'), improvement.create],
    ['GET', '/improvements/export', 'improvements.export', p('assets.improvement.export'), improvementReports.exportAll],
    ['POST', '/improvements', 'improvements.store', p('assets.improvement.create'), improvement.store],
    ['GET', '/improvements/:id', 'improvements.show', p('assets.improvement.read'), improvement.show],
    ['POST', '/improvements/:id', 'improvements.update', p('assets.improvement.update'), improvement.update],
    ['GET', '/improvements/:id/delete', 'improvements.delete', p('assets.improvement.delete'), improvement.confirmDelete],
    ['POST', '/improvements/:id/delete', 'improvements.destroy', p('assets.improvement.delete'), improvement.destroy],
    ['POST', '/improvements/:id/complete', 'improvements.complete', p('assets.improvement.complete'), improvement.act('complete')],
    ['GET', '/revaluations', 'revaluations.index', p('assets.revaluation.read'), revaluation.index],
    ['GET', '/revaluations/new', 'revaluations.new', p('assets.revaluation.create'), revaluation.create],
    ['POST', '/revaluations', 'revaluations.store', p('assets.revaluation.create'), revaluation.store],
    ['GET', '/revaluations/:id', 'revaluations.show', p('assets.revaluation.read'), revaluation.show],
    ['POST', '/revaluations/:id', 'revaluations.update', p('assets.revaluation.update'), revaluation.update],
    ['GET', '/revaluations/:id/delete', 'revaluations.delete', p('assets.revaluation.delete'), revaluation.confirmDelete],
    ['POST', '/revaluations/:id/delete', 'revaluations.destroy', p('assets.revaluation.delete'), revaluation.destroy],
    ['POST', '/revaluations/:id/post', 'revaluations.post', p('assets.revaluation.post'), revaluation.act('post')],
    ['GET', '/transfers', 'transfers.index', p('assets.transfer.read'), transfer.index],
    ['GET', '/transfers/new', 'transfers.new', p('assets.transfer.create'), transfer.create],
    ['POST', '/transfers', 'transfers.store', p('assets.transfer.create'), transfer.store],
    ['GET', '/transfers/:id', 'transfers.show', p('assets.transfer.read'), transfer.show],
    ['POST', '/transfers/:id', 'transfers.update', p('assets.transfer.update'), transfer.update],
    ['GET', '/transfers/:id/delete', 'transfers.delete', p('assets.transfer.delete'), transfer.confirmDelete],
    ['POST', '/transfers/:id/delete', 'transfers.destroy', p('assets.transfer.delete'), transfer.destroy],
    ['POST', '/transfers/:id/complete', 'transfers.complete', p('assets.transfer.complete'), transfer.act('complete')],
    ['GET', '/counts', 'counts.index', p('assets.count.read'), count.index],
    ['GET', '/counts/new', 'counts.new', p('assets.count.create'), count.create],
    ['POST', '/counts', 'counts.store', p('assets.count.create'), count.store],
    ['GET', '/counts/:id', 'counts.show', p('assets.count.read'), count.show],
    ['POST', '/counts/:id', 'counts.update', p('assets.count.update'), count.update],
    ['GET', '/counts/:id/delete', 'counts.delete', p('assets.count.delete'), count.confirmDelete],
    ['POST', '/counts/:id/delete', 'counts.destroy', p('assets.count.delete'), count.destroy],
    ['POST', '/counts/:id/start', 'counts.start', p('assets.count.start'), count.act('start')],
    ['POST', '/counts/:id/complete', 'counts.complete', p('assets.count.complete'), count.act('complete')],
    ['POST', '/counts/:id/cancel', 'counts.cancel', p('assets.count.cancel'), count.act('cancel')],
    ['POST', '/counts/:id/scan', 'counts.scan', p('assets.count.update'), countLines.scan],
    ['POST', '/counts/:id/lines', 'counts.lines', p('assets.count.update'), countLines.save],
    ['POST', '/counts/:id/transfer', 'counts.transfer', p('assets.transfer.create'), countLines.transfer],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
