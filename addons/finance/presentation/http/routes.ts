import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as ledger from './controllers/ledger.controller.ts'
import { invoiceController } from './controllers/invoices.controller.ts'
// atlas:imports

/** Finans ekranları: /finance/... (Modül Kitapçığı finance, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const documents = (
    prefix: string,
    c: ReturnType<typeof invoiceController>,
    perm: { read: string; create: string; update: string; delete: string; export: string }
  ): Array<[Method, string, string, RouteAccess, Handler]> => [
    // /:id'den önce: sabit yol parametreli yola takılmasın.
    ['GET', `/${prefix}/export`, `${prefix}.export`, p(perm.export), c.exportList],
    ['GET', `/${prefix}`, `${prefix}.index`, p(perm.read), c.index],
    ['GET', `/${prefix}/new`, `${prefix}.new`, p(perm.create), c.create],
    ['POST', `/${prefix}`, `${prefix}.store`, p(perm.create), c.store],
    ['GET', `/${prefix}/:id`, `${prefix}.show`, p(perm.read), c.show],
    ['POST', `/${prefix}/:id`, `${prefix}.update`, p(perm.update), c.update],
    ['POST', `/${prefix}/:id/lines`, `${prefix}.lines.store`, p(perm.update), c.addLine],
    ['POST', `/${prefix}/:id/lines/:lineId/delete`, `${prefix}.lines.remove`, p(perm.update), c.removeLine],
    // Kesinleştir ve iptal; asıl yetki komutta denetlenir.
    ['POST', `/${prefix}/:id/actions/:action`, `${prefix}.act`, p(perm.read), c.act],
    ['GET', `/${prefix}/:id/delete`, `${prefix}.delete`, p(perm.delete), c.confirmDelete],
    ['POST', `/${prefix}/:id/delete`, `${prefix}.destroy`, p(perm.delete), c.destroy],
  ]
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('finance.workspace.read'), workspace.index],
    ...documents('invoices', invoiceController('out'), {
      read: 'finance.invoice.read',
      create: 'finance.invoice.create',
      update: 'finance.invoice.update',
      delete: 'finance.invoice.delete',
      export: 'finance.invoice.export',
    }),
    ...documents('bills', invoiceController('in'), {
      read: 'finance.vendor-bill.read',
      create: 'finance.vendor-bill.create',
      update: 'finance.vendor-bill.create',
      delete: 'finance.vendor-bill.create',
      export: 'finance.vendor-bill.read',
    }),
    ['GET', '/partners', 'partners.index', p('finance.ledger.read'), ledger.index],
    ['GET', '/partners/:id', 'partners.show', p('finance.ledger.read'), ledger.show],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
