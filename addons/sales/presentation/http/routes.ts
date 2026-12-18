import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as docs from './controllers/documents.controller.ts'
import * as setup from './controllers/setup.controller.ts'

/** Satış ekranları: /sales/... (Modül Kitapçığı sales, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string) => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = []
  for (const kind of ['quotation', 'order'] as const) {
    const prefix = kind === 'quotation' ? 'quotations' : 'orders'
    const perm = (action: string) => p(`sales.${kind}.${action}`)
    routes.push(
      ['GET', `/${prefix}`, `${prefix}.index`, perm('read'), docs.index(kind)],
      ['GET', `/${prefix}/new`, `${prefix}.new`, perm('create'), docs.create(kind)],
      ['POST', `/${prefix}`, `${prefix}.store`, perm('create'), docs.store(kind)],
      ['GET', `/${prefix}/:id`, `${prefix}.show`, perm('read'), docs.show(kind)],
      ['POST', `/${prefix}/:id`, `${prefix}.update`, perm('update'), docs.update(kind)],
      ['POST', `/${prefix}/:id/lines`, `${prefix}.lines.store`, perm('update'), docs.addLine(kind)],
      ['POST', `/${prefix}/:id/lines/:lineId/delete`, `${prefix}.lines.remove`, perm('update'), docs.removeLine(kind)],
      // Süreç düğmeleri; asıl yetki komutta denetlenir (gönder, onayla, iptal ayrı izinlerdir).
      ['POST', `/${prefix}/:id/actions/:action`, `${prefix}.act`, perm('read'), docs.act(kind)],
      ['GET', `/${prefix}/:id/delete`, `${prefix}.delete`, perm('delete'), docs.confirmDelete(kind)],
      ['POST', `/${prefix}/:id/delete`, `${prefix}.destroy`, perm('delete'), docs.destroy(kind)]
    )
  }
  routes.push(
    ['GET', '/terms', 'terms.index', p('sales.order.read'), setup.termsIndex],
    ['POST', '/terms', 'terms.store', p('sales.discount-agreement.manage'), setup.termsStore],
    ['GET', '/lost-reasons', 'lost-reasons.index', p('sales.settings.manage'), setup.reasonsIndex],
    ['POST', '/lost-reasons', 'lost-reasons.store', p('sales.settings.manage'), setup.reasonsSave],
    ['POST', '/lost-reasons/:id', 'lost-reasons.update', p('sales.settings.manage'), setup.reasonsSave],
    ['GET', '/settings', 'settings.show', p('sales.settings.manage'), setup.settingsShow],
    ['POST', '/settings', 'settings.update', p('sales.settings.manage'), setup.settingsUpdate]
  )
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
