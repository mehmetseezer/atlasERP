import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetAdjustment, GetCount, GetLocation, GetLot, GetTransfer, GetWarehouse } from '../../contracts/index.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as warehouse from './controllers/warehouse.controller.ts'
import * as location from './controllers/location.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as transfers from './controllers/transfers.controller.ts'
import * as stock from './controllers/stock.controller.ts'
import * as counts from './controllers/counts.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as lots from './controllers/lots.controller.ts'
import * as products from './controllers/products.controller.ts'
import * as adjustments from './controllers/adjustments.controller.ts'
import * as shelves from './controllers/shelves.controller.ts'
import * as flow from './controllers/flow.controller.ts'
import * as mobileCount from './controllers/mobile-count.controller.ts'
import * as periodLocks from './controllers/period-locks.controller.ts'
import * as replenishment from './controllers/replenishment.controller.ts'
import * as valuation from './controllers/valuation.controller.ts'
import { GetReorderRule } from '../../contracts/reorder-rule.ts'
import * as reorderRule from './controllers/reorder-rule.controller.ts'
import * as reorderRuleReports from './controllers/reorder-rule-reports.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'warehouses.index': {},
  'locations.index': {},
  'quants.index': {},
  'moves.index': {},
  'lots.index': {},
  'counts.index': { open: true },
  'products.index': {},
  'adjustments.index': { open: true },
  'valuations.index': {},
  'cost-closings.index': {},
  ...Object.fromEntries(Object.keys(transfers.KINDS).map((kind) => [`${kind}.index`, { mine: true, open: true } as const])),
  'reorder-rules.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'transfers.show': { type: 'stock.transfer', read: GetTransfer, edit: 'stock.transfer.update' },
  'counts.show': { type: 'stock.count', read: GetCount, edit: 'stock.count.create' },
  'adjustments.show': { type: 'stock.adjustment', read: GetAdjustment, edit: 'stock.adjustment.create' },
  'lots.show': { type: 'stock.lot', read: GetLot, edit: 'stock.transfer.update' },
  'warehouses.show': { type: 'stock.warehouse', read: GetWarehouse, edit: 'stock.warehouse.manage' },
  'locations.show': { type: 'stock.location', read: GetLocation, edit: 'stock.warehouse.manage' },
  'reorder-rules.show': { type: 'stock.reorder-rule', read: GetReorderRule, edit: 'stock.reorder-rule.update' },
  // atlas:records
}

/** Stok yönetimi ekranları: /stock/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  const READ = p('stock.move.read')
  const MANAGE = p('stock.warehouse.manage')
  const T = (action: string) => p(`stock.transfer.${action}`)
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('stock.workspace.read'), workspace.index],
    ['GET', '/warehouses', 'warehouses.index', READ, warehouse.index],
    ['GET', '/warehouses/new', 'warehouses.new', MANAGE, warehouse.create],
    ['POST', '/warehouses', 'warehouses.store', MANAGE, warehouse.store],
    ['GET', '/warehouses/:id', 'warehouses.show', READ, warehouse.show],
    ['POST', '/warehouses/:id', 'warehouses.update', MANAGE, warehouse.update],
    ['GET', '/warehouses/:id/delete', 'warehouses.delete', MANAGE, warehouse.confirmDelete],
    ['POST', '/warehouses/:id/delete', 'warehouses.destroy', MANAGE, warehouse.destroy],
    ['GET', '/locations', 'locations.index', READ, location.index],
    ['GET', '/locations/new', 'locations.new', MANAGE, location.create],
    ['POST', '/locations', 'locations.store', MANAGE, location.store],
    ['GET', '/locations/grid', 'locations.grid', MANAGE, shelves.create],
    ['POST', '/locations/grid', 'locations.grid.store', MANAGE, shelves.store],
    ['GET', '/locations/labels', 'locations.labels', READ, shelves.labels],
    ['GET', '/locations/:id', 'locations.show', READ, location.show],
    ['POST', '/locations/:id', 'locations.update', MANAGE, location.update],
    ['GET', '/locations/:id/delete', 'locations.delete', MANAGE, location.confirmDelete],
    ['POST', '/locations/:id/delete', 'locations.destroy', MANAGE, location.destroy],
    ['GET', '/settings', 'settings.show', READ, settings.show],
    ['POST', '/settings', 'settings.update', p('stock.settings.manage'), settings.update],
    ['POST', '/settings/consistency', 'settings.consistency', p('stock.settings.manage'), settings.consistency],
    ...(Object.keys(transfers.KINDS) as transfers.Kind[]).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/${kind}`, `${kind}.index`, T('read'), transfers.index(kind)],
      ...(transfers.MANUAL_KINDS.includes(kind)
        ? ([
            ['GET', `/${kind}/new`, `${kind}.new`, T('create'), transfers.create(kind)],
            ['POST', `/${kind}`, `${kind}.store`, T('create'), transfers.store(kind)],
          ] as Array<[Method, string, string, RouteAccess, Handler]>)
        : []),
    ]),
    ['GET', '/transfers/:id', 'transfers.show', T('read'), transfers.show],
    ['POST', '/transfers/:id', 'transfers.update', T('update'), transfers.update],
    ['POST', '/transfers/:id/transport', 'transfers.transport', T('update'), transfers.transport],
    ['POST', '/transfers/:id/document', 'transfers.document', T('update'), transfers.document],
    ['POST', '/transfers/:id/request', 'transfers.request', T('create'), transfers.request],
    ['POST', '/transfers/:id/return-transit', 'transfers.return-transit', T('cancel'), transfers.act('return-transit')],
    ['POST', '/transfers/:id/write-off', 'transfers.write-off', p('stock.adjustment.approve'), transfers.act('write-off')],
    ['GET', '/transfers/:id/print', 'transfers.print', T('read'), transfers.print],
    ['POST', '/transfers/:id/lines', 'transfers.lines.store', T('update'), transfers.addLine],
    ['POST', '/transfers/:id/lines/:lineId/remove', 'transfers.lines.remove', T('update'), transfers.removeLine],
    ['POST', '/transfers/:id/confirm', 'transfers.confirm', T('confirm'), transfers.act('confirm')],
    ['POST', '/transfers/:id/check', 'transfers.check', T('confirm'), transfers.act('check')],
    ['POST', '/transfers/:id/cancel', 'transfers.cancel', T('cancel'), transfers.act('cancel')],
    ['POST', '/transfers/:id/return', 'transfers.return', T('create'), transfers.act('return')],
    ['POST', '/transfers/:id/validate', 'transfers.validate', T('validate'), transfers.validate],
    ['GET', '/transfers/:id/scan', 'transfers.scan', T('read'), flow.scan],
    ['POST', '/transfers/:id/pick', 'transfers.pick', T('validate'), flow.pick],
    ['POST', '/transfers/:id/undo-pick', 'transfers.undo-pick', T('validate'), flow.undoPick],
    ['POST', '/transfers/:id/packages', 'transfers.packages.store', T('validate'), flow.addPackage],
    ['POST', '/transfers/:id/packages/:packageId/remove', 'transfers.packages.remove', T('validate'), flow.removePackage],
    ['GET', '/work', 'work.index', T('read'), flow.work],
    ['GET', '/work/pick-list', 'work.pick-list', T('read'), flow.pickList],
    ['POST', '/work/pick', 'work.pick', T('validate'), flow.pickMany],
    ['GET', '/products', 'products.index', READ, products.index],
    ['GET', '/products/:id', 'products.show', READ, products.show],
    ['GET', '/adjustments', 'adjustments.index', p('stock.adjustment.read'), adjustments.index],
    ['GET', '/adjustments/new', 'adjustments.new', p('stock.adjustment.create'), adjustments.create],
    ['POST', '/adjustments', 'adjustments.store', p('stock.adjustment.create'), adjustments.store],
    ['GET', '/adjustments/:id', 'adjustments.show', p('stock.adjustment.read'), adjustments.show],
    ['POST', '/adjustments/:id', 'adjustments.update', p('stock.adjustment.create'), adjustments.update],
    ['POST', '/adjustments/:id/lines', 'adjustments.lines.store', p('stock.adjustment.create'), adjustments.addLine],
    ['POST', '/adjustments/:id/lines/:lineId/remove', 'adjustments.lines.remove', p('stock.adjustment.create'), adjustments.removeLine],
    ['POST', '/adjustments/:id/submit', 'adjustments.submit', p('stock.adjustment.create'), adjustments.act('submit')],
    ['POST', '/adjustments/:id/approve', 'adjustments.approve', p('stock.adjustment.approve'), adjustments.act('approve')],
    ['POST', '/adjustments/:id/return', 'adjustments.return', p('stock.adjustment.approve'), adjustments.act('return')],
    ['POST', '/adjustments/:id/cancel', 'adjustments.cancel', p('stock.adjustment.create'), adjustments.act('cancel')],
    ['GET', '/quants', 'quants.index', READ, stock.quants],
    ['GET', '/moves', 'moves.index', READ, stock.moves],
    ['GET', '/lots', 'lots.index', READ, lots.index],
    ['GET', '/lots/:id', 'lots.show', READ, lots.show],
    ['POST', '/lots/:id', 'lots.update', MANAGE, lots.update],
    ['GET', '/counts', 'counts.index', p('stock.count.read'), counts.index],
    ['GET', '/counts/new', 'counts.new', p('stock.count.create'), counts.create],
    ['POST', '/counts', 'counts.store', p('stock.count.create'), counts.store],
    ['GET', '/counts/:id', 'counts.show', p('stock.count.read'), counts.show],
    ['POST', '/counts/:id/entries', 'counts.entries', p('stock.count.create'), counts.entries],
    ['GET', '/counts/:id/mobile', 'counts.mobile', p('stock.count.create'), mobileCount.show],
    ['POST', '/counts/:id/mobile/scan', 'counts.mobile.scan', p('stock.count.create'), mobileCount.scan],
    ['POST', '/counts/:id/mobile', 'counts.mobile.save', p('stock.count.create'), mobileCount.save],
    ['GET', '/counts/:id/sheet', 'counts.sheet', p('stock.count.read'), counts.sheet],
    ['POST', '/counts/:id/recount', 'counts.recount', p('stock.count.create'), counts.recount],
    ['POST', '/counts/:id/zero', 'counts.zero', p('stock.count.create'), counts.act('zero')],
    ['POST', '/counts/:id/start', 'counts.start', p('stock.count.create'), counts.act('start')],
    ['POST', '/counts/:id/review', 'counts.review', p('stock.count.create'), counts.act('review')],
    ['POST', '/counts/:id/validate', 'counts.validate', p('stock.count.validate'), counts.act('validate')],
    ['POST', '/counts/:id/cancel', 'counts.cancel', p('stock.count.create'), counts.act('cancel')],
    ['GET', '/reports/inventory', 'reports.inventory', p('stock.valuation.read'), reports.inventory],
    ['GET', '/reports/expiry', 'reports.expiry', READ, reports.expiry],
    ['GET', '/reports/count-differences', 'reports.count-differences', p('stock.count.read'), reports.countDifferences],
    ['GET', '/reports/aging', 'reports.aging', p('stock.valuation.read'), reports.aging],
    ['GET', '/reports/abc', 'reports.abc', p('stock.valuation.read'), reports.abc],
    ['GET', '/reports/turnover', 'reports.turnover', p('stock.valuation.read'), reports.turnover],
    ['GET', '/reports/dead-stock', 'reports.dead-stock', p('stock.valuation.read'), reports.deadStock],
    ['GET', '/valuations', 'valuations.index', p('stock.valuation.read'), valuation.index],
    ['GET', '/cost-closings', 'cost-closings.index', p('stock.valuation.read'), valuation.closings],
    ['POST', '/cost-closings', 'cost-closings.store', p('stock.valuation.close'), valuation.close],
    ['GET', '/period-locks', 'period-locks.index', p('stock.valuation.read'), periodLocks.index],
    ['POST', '/period-locks', 'period-locks.store', p('stock.valuation.close'), periodLocks.lock],
    ['POST', '/period-locks/unlock', 'period-locks.unlock', p('stock.valuation.close'), periodLocks.unlock],
    ['GET', '/replenishment', 'replenishment.index', p('stock.reorder-rule.read'), replenishment.index],
    ['POST', '/replenishment', 'replenishment.run', p('stock.order.request'), replenishment.run],
    ['GET', '/reorder-rules', 'reorder-rules.index', p('stock.reorder-rule.read'), reorderRule.index],
    ['GET', '/reorder-rules/new', 'reorder-rules.new', p('stock.reorder-rule.create'), reorderRule.create],
    ['GET', '/reorder-rules/export', 'reorder-rules.export', p('stock.reorder-rule.export'), reorderRuleReports.exportAll],
    ['POST', '/reorder-rules', 'reorder-rules.store', p('stock.reorder-rule.create'), reorderRule.store],
    ['GET', '/reorder-rules/:id', 'reorder-rules.show', p('stock.reorder-rule.read'), reorderRule.show],
    ['POST', '/reorder-rules/:id', 'reorder-rules.update', p('stock.reorder-rule.update'), reorderRule.update],
    ['GET', '/reorder-rules/:id/delete', 'reorder-rules.delete', p('stock.reorder-rule.delete'), reorderRule.confirmDelete],
    ['POST', '/reorder-rules/:id/delete', 'reorder-rules.destroy', p('stock.reorder-rule.delete'), reorderRule.destroy],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
