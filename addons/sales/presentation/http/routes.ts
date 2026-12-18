import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as docs from './controllers/documents.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as returns from './controllers/returns.controller.ts'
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
      ['POST', `/${prefix}/:id/delete`, `${prefix}.destroy`, perm('delete'), docs.destroy(kind)],
      ['GET', `/${prefix}/:id/proforma`, `${prefix}.proforma`, perm('read'), reports.proforma(kind)]
    )
  }
  routes.push(
    ['GET', '/workspace', 'workspace', p('sales.order.read'), reports.workspace],
    ['GET', '/returns', 'returns.index', p('sales.return.read'), returns.index],
    ['GET', '/returns/new', 'returns.new', p('sales.return.create'), returns.create],
    ['POST', '/returns', 'returns.store', p('sales.return.create'), returns.store],
    ['GET', '/returns/:id', 'returns.show', p('sales.return.read'), returns.show],
    ['POST', '/returns/:id', 'returns.update', p('sales.return.create'), returns.update],
    // Onay ve iptalin asıl yetkisi komutta denetlenir.
    ['POST', '/returns/:id/actions/:action', 'returns.act', p('sales.return.read'), returns.act],
    ['GET', '/returns/:id/delete', 'returns.delete', p('sales.return.create'), returns.confirmDelete],
    ['POST', '/returns/:id/delete', 'returns.destroy', p('sales.return.create'), returns.destroy],
    ['GET', '/reports/summary', 'reports.summary', p('sales.report.read'), reports.summary],
    ['GET', '/reports/order-aging', 'reports.aging', p('sales.report.read'), reports.aging],
    ['GET', '/reports/pending-deliveries', 'reports.pending', p('sales.report.read'), reports.pending],
    ['GET', '/reports/uninvoiced-deliveries', 'reports.uninvoiced', p('sales.report.read'), reports.uninvoiced],
    ['GET', '/terms', 'terms.index', p('sales.order.read'), setup.termsIndex],
    ['POST', '/terms', 'terms.store', p('sales.discount-agreement.manage'), setup.termsStore],
    ['GET', '/lost-reasons', 'lost-reasons.index', p('sales.settings.manage'), setup.reasonsIndex('lost')],
    ['POST', '/lost-reasons', 'lost-reasons.store', p('sales.settings.manage'), setup.reasonsSave('lost')],
    ['POST', '/lost-reasons/:id', 'lost-reasons.update', p('sales.settings.manage'), setup.reasonsSave('lost')],
    ['GET', '/return-reasons', 'return-reasons.index', p('sales.settings.manage'), setup.reasonsIndex('return')],
    ['POST', '/return-reasons', 'return-reasons.store', p('sales.settings.manage'), setup.reasonsSave('return')],
    ['POST', '/return-reasons/:id', 'return-reasons.update', p('sales.settings.manage'), setup.reasonsSave('return')],
    ['GET', '/settings', 'settings.show', p('sales.settings.manage'), setup.settingsShow],
    ['POST', '/settings', 'settings.update', p('sales.settings.manage'), setup.settingsUpdate]
  )
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
