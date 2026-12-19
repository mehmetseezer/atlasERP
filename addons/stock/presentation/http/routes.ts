import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as warehouse from './controllers/warehouse.controller.ts'
import * as location from './controllers/location.controller.ts'
import * as settings from './controllers/settings.controller.ts'
// atlas:imports

/** Stok yönetimi ekranları: /stock/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  const READ = p('stock.move.read')
  const MANAGE = p('stock.warehouse.manage')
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
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
