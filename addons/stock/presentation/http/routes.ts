import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as warehouse from './controllers/warehouse.controller.ts'
import * as location from './controllers/location.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as transfers from './controllers/transfers.controller.ts'
import * as stock from './controllers/stock.controller.ts'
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
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
