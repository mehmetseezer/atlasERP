import { respond, type HttpRegistry, type HttpRequestContext, type HttpResponse, type ListDefinition, type RecordDefinition, type RouteAccess } from '@atlas/sdk'
import { GetQuotation, GetSalesOrder, GetSalesReturn } from '../../contracts/index.ts'
import * as billing from './controllers/billing.controller.ts'
import * as docs from './controllers/documents.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as returns from './controllers/returns.controller.ts'
import * as setup from './controllers/setup.controller.ts'
import * as workspace from './controllers/workspace.controller.ts'
import { GetTeam } from '../../contracts/team.ts'
import * as team from './controllers/team.controller.ts'
import * as teamReports from './controllers/team-reports.controller.ts'
import { GetTarget } from '../../contracts/target.ts'
import * as target from './controllers/target.controller.ts'
import * as targetReports from './controllers/target-reports.controller.ts'
import { GetDiscountAgreement } from '../../contracts/discount-agreement.ts'
import * as discountAgreement from './controllers/discount-agreement.controller.ts'
import * as discountAgreementReports from './controllers/discount-agreement-reports.controller.ts'
// atlas:imports

/** Menü kısayolları: [ad, hedef yol, menüde görünme izni]. */
export const SHORTCUTS = [
  ['customers', '/contacts/customers', 'sales.order.read'],
  ['pricelists', '/product/pricelists', 'sales.order.read'],
  ['approval-rules', '/base/approval-rules', 'sales.settings.manage'],
  ['sequences', '/base/sequences', 'sales.settings.manage'],
] as const

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'returns.index': { mine: true, open: true },
  'lost-reasons.index': {},
  'return-reasons.index': {},
  'quotations.index': { mine: true, open: true },
  'orders.index': { mine: true, open: true },
  'teams.index': { mine: true },
  'targets.index': { mine: true },
  'discount-agreements.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'quotations.show': { type: 'sales.quotation', read: GetQuotation, edit: 'sales.quotation.update', messages: { permission: 'sales.quotation.write-message' } },
  'orders.show': { type: 'sales.order', read: GetSalesOrder, edit: 'sales.order.update', messages: { permission: 'sales.order.write-message' } },
  'returns.show': { type: 'sales.return', read: GetSalesReturn, edit: 'sales.return.create' },
  'teams.show': { type: 'sales.team', read: GetTeam, edit: 'sales.team.update' },
  'targets.show': { type: 'sales.target', read: GetTarget, edit: 'sales.target.update' },
  'discount-agreements.show': { type: 'sales.discount-agreement', read: GetDiscountAgreement, edit: 'sales.discount-agreement.update' },
  // atlas:records
}

/** Satış ekranları: /sales/... (Modül Kitapçığı sales, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    // /orders/:id'den önce: sabit yol parametreli yola takılmasın.
    ['GET', '/orders/export', 'orders.export', p('sales.order.export'), reports.exportOrders],
    ['GET', '/teams', 'teams.index', p('sales.team.read'), team.index],
    ['GET', '/teams/new', 'teams.new', p('sales.team.create'), team.create],
    ['GET', '/teams/export', 'teams.export', p('sales.team.export'), teamReports.exportAll],
    ['POST', '/teams', 'teams.store', p('sales.team.create'), team.store],
    ['GET', '/teams/:id', 'teams.show', p('sales.team.read'), team.show],
    ['POST', '/teams/:id', 'teams.update', p('sales.team.update'), team.update],
    ['GET', '/teams/:id/delete', 'teams.delete', p('sales.team.delete'), team.confirmDelete],
    ['POST', '/teams/:id/delete', 'teams.destroy', p('sales.team.delete'), team.destroy],
    ['GET', '/targets', 'targets.index', p('sales.target.read'), target.index],
    ['GET', '/targets/new', 'targets.new', p('sales.target.create'), target.create],
    ['GET', '/targets/export', 'targets.export', p('sales.target.export'), targetReports.exportAll],
    ['POST', '/targets', 'targets.store', p('sales.target.create'), target.store],
    ['GET', '/targets/:id', 'targets.show', p('sales.target.read'), target.show],
    ['POST', '/targets/:id', 'targets.update', p('sales.target.update'), target.update],
    ['GET', '/targets/:id/delete', 'targets.delete', p('sales.target.delete'), target.confirmDelete],
    ['POST', '/targets/:id/delete', 'targets.destroy', p('sales.target.delete'), target.destroy],
    ['GET', '/discount-agreements', 'discount-agreements.index', p('sales.discount-agreement.read'), discountAgreement.index],
    ['GET', '/discount-agreements/new', 'discount-agreements.new', p('sales.discount-agreement.create'), discountAgreement.create],
    ['GET', '/discount-agreements/export', 'discount-agreements.export', p('sales.discount-agreement.export'), discountAgreementReports.exportAll],
    ['POST', '/discount-agreements', 'discount-agreements.store', p('sales.discount-agreement.create'), discountAgreement.store],
    ['GET', '/discount-agreements/:id', 'discount-agreements.show', p('sales.discount-agreement.read'), discountAgreement.show],
    ['POST', '/discount-agreements/:id', 'discount-agreements.update', p('sales.discount-agreement.update'), discountAgreement.update],
    ['GET', '/discount-agreements/:id/delete', 'discount-agreements.delete', p('sales.discount-agreement.delete'), discountAgreement.confirmDelete],
    ['POST', '/discount-agreements/:id/delete', 'discount-agreements.destroy', p('sales.discount-agreement.delete'), discountAgreement.destroy],
    // atlas:routes
  ]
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
      ['GET', `/${prefix}/:id/proforma`, `${prefix}.proforma`, perm('read'), reports.proforma(kind)],
      ['GET', `/${prefix}/:id/pdf`, `${prefix}.pdf`, perm('read'), docs.pdf(kind)],
      ['GET', `/${prefix}/:id/print`, `${prefix}.print`, perm('read'), reports.print(kind)]
    )
  }
  routes.push(
    ['GET', '/quotations/:id/convert', 'quotations.convert', p('sales.quotation.confirm'), (ctx) => docs.convert(ctx)],
    ['GET', '/billing', 'billing.index', p('sales.order.read'), billing.index],
    // Taslağı açma yetkisi finance komutunda denetlenir.
    ['POST', '/billing', 'billing.invoice', p('sales.order.read'), billing.invoice],
    ['GET', '/reports/quotation-outcomes', 'reports.quotations', p('sales.report.read'), reports.quotations],
    ['GET', '/workspace', 'workspace', p('sales.order.read'), workspace.index],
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
    ['GET', '/reports/target-performance', 'reports.targets', p('sales.report.read'), reports.targets],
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
    ['POST', '/settings', 'settings.update', p('sales.settings.manage'), setup.settingsUpdate],
    // Satış menüsünden başka modüllerin ekranlarına kısayollar (Modül Kitapçığı sales, "Ekranlar ve menü").
    // Menü yalnızca modülün kendi route'una bağlanabildiği için bu route'lar hedefe yönlendirir;
    // hedef ekran kendi iznini ayrıca denetler.
    ...SHORTCUTS.map(([name, to, permission]): [Method, string, string, RouteAccess, Handler] => [
      'GET',
      `/go/${name}`,
      `go.${name}`,
      p(permission),
      () => Promise.resolve(respond.redirect(to, 302)),
    ])
  )
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
