import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as warehouse from './controllers/warehouse.controller.ts'
import * as location from './controllers/location.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as transfers from './controllers/transfers.controller.ts'
import * as stock from './controllers/stock.controller.ts'
import * as counts from './controllers/counts.controller.ts'
import * as reports from './controllers/reports.controller.ts'
// atlas:imports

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
    ['GET', '/locations/:id', 'locations.show', READ, location.show],
    ['POST', '/locations/:id', 'locations.update', MANAGE, location.update],
    ['GET', '/locations/:id/delete', 'locations.delete', MANAGE, location.confirmDelete],
    ['POST', '/locations/:id/delete', 'locations.destroy', MANAGE, location.destroy],
    ['GET', '/settings', 'settings.show', READ, settings.show],
    ['POST', '/settings', 'settings.update', p('stock.settings.manage'), settings.update],
    ...(Object.keys(transfers.KINDS) as transfers.Kind[]).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/${kind}`, `${kind}.index`, T('read'), transfers.index(kind)],
      ['GET', `/${kind}/new`, `${kind}.new`, T('create'), transfers.create(kind)],
      ['POST', `/${kind}`, `${kind}.store`, T('create'), transfers.store(kind)],
    ]),
    ['GET', '/transfers/:id', 'transfers.show', T('read'), transfers.show],
    ['POST', '/transfers/:id', 'transfers.update', T('update'), transfers.update],
    ['POST', '/transfers/:id/lines', 'transfers.lines.store', T('update'), transfers.addLine],
    ['POST', '/transfers/:id/lines/:lineId/remove', 'transfers.lines.remove', T('update'), transfers.removeLine],
    ['POST', '/transfers/:id/confirm', 'transfers.confirm', T('confirm'), transfers.act('confirm')],
    ['POST', '/transfers/:id/check', 'transfers.check', T('confirm'), transfers.act('check')],
    ['POST', '/transfers/:id/cancel', 'transfers.cancel', T('cancel'), transfers.act('cancel')],
    ['POST', '/transfers/:id/return', 'transfers.return', T('create'), transfers.act('return')],
    ['POST', '/transfers/:id/validate', 'transfers.validate', T('validate'), transfers.validate],
    ['GET', '/quants', 'quants.index', READ, stock.quants],
    ['GET', '/moves', 'moves.index', READ, stock.moves],
    ['GET', '/counts', 'counts.index', p('stock.count.read'), counts.index],
    ['GET', '/counts/new', 'counts.new', p('stock.count.create'), counts.create],
    ['POST', '/counts', 'counts.store', p('stock.count.create'), counts.store],
    ['GET', '/counts/:id', 'counts.show', p('stock.count.read'), counts.show],
    ['POST', '/counts/:id/entries', 'counts.entries', p('stock.count.create'), counts.entries],
    ['POST', '/counts/:id/start', 'counts.start', p('stock.count.create'), counts.act('start')],
    ['POST', '/counts/:id/review', 'counts.review', p('stock.count.create'), counts.act('review')],
    ['POST', '/counts/:id/validate', 'counts.validate', p('stock.count.validate'), counts.act('validate')],
    ['POST', '/counts/:id/cancel', 'counts.cancel', p('stock.count.create'), counts.act('cancel')],
    ['GET', '/reports/inventory', 'reports.inventory', p('stock.valuation.read'), reports.inventory],
    ['GET', '/reports/expiry', 'reports.expiry', READ, reports.expiry],
    ['GET', '/reports/count-differences', 'reports.count-differences', p('stock.count.read'), reports.countDifferences],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
