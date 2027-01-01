import { respond, type HttpRegistry, type HttpRequestContext, type HttpResponse, type ListDefinition, type RecordDefinition, type RouteAccess } from '@atlas/sdk'
import { GetAgreement, GetPurchaseOrder, GetPurchaseRequisition, GetImportFile, GetPurchaseReturn, GetRfq, GetSupplierPriceRecord } from '../../contracts/index.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as orders from './controllers/orders.controller.ts'
import * as supplierPrices from './controllers/supplier-prices.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as imports from './controllers/imports.controller.ts'
import * as returns from './controllers/returns.controller.ts'
import * as requisitions from './controllers/requisitions.controller.ts'
import * as match from './controllers/match.controller.ts'
import * as rfqs from './controllers/rfqs.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as agreements from './controllers/agreements.controller.ts'
import * as reorder from './controllers/reorder.controller.ts'
import * as pool from './controllers/pool.controller.ts'
import * as billing from './controllers/billing.controller.ts'
import * as scores from './controllers/scores.controller.ts'
// atlas:imports

/** Menü kısayolları: [ad, hedef yol, menüde görünme izni]. */
export const SHORTCUTS = [
  ['suppliers', '/contacts/suppliers', 'purchase.order.read'],
  ['approval-rules', '/base/approval-rules', 'purchase.settings.manage'],
  ['sequences', '/base/sequences', 'purchase.settings.manage'],
] as const

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'requisitions.index': { mine: true, open: true },
  'rfqs.index': { mine: true, open: true },
  'agreements.index': { open: true },
  'match.index': {},
  'scores.index': {},
  'orders.index': { mine: true, open: true },
  'supplier-prices.index': {},
  'returns.index': { mine: true, open: true },
  'imports.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'requisitions.show': { type: 'purchase.requisition', read: GetPurchaseRequisition, edit: 'purchase.requisition.update' },
  'rfqs.show': { type: 'purchase.rfq', read: GetRfq, edit: 'purchase.rfq.create', messages: { permission: 'purchase.rfq.write-message' } },
  'agreements.show': { type: 'purchase.agreement', read: GetAgreement, edit: 'purchase.agreement.manage' },
  'orders.show': { type: 'purchase.order', read: GetPurchaseOrder, edit: 'purchase.order.update', messages: { permission: 'purchase.order.write-message' } },
  'returns.show': { type: 'purchase.return', read: GetPurchaseReturn, edit: 'purchase.return.create' },
  'imports.show': { type: 'purchase.import-file', read: GetImportFile, edit: 'purchase.import.manage' },
  'supplier-prices.show': { type: 'purchase.supplier-price', read: GetSupplierPriceRecord, edit: 'purchase.supplier-price.manage' },
  // atlas:records
}

/** Satın alma ekranları: /purchase/... (Modül Kitapçığı 15.7). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('purchase.workspace.read'), workspace.index],
    // /orders/:id'den önce: sabit yol parametreli yola takılmasın.
    ['GET', '/requisitions', 'requisitions.index', p('purchase.requisition.read'), requisitions.index],
    ['GET', '/requisitions/new', 'requisitions.new', p('purchase.requisition.create'), requisitions.create],
    ['POST', '/requisitions', 'requisitions.store', p('purchase.requisition.create'), requisitions.store],
    ['GET', '/requisitions/:id', 'requisitions.show', p('purchase.requisition.read'), requisitions.show],
    ['POST', '/requisitions/:id', 'requisitions.update', p('purchase.requisition.update'), requisitions.update],
    // Süreç düğmeleri (gönder, onayla, reddet, iptal, siparişe aktar); asıl yetki komutta denetlenir.
    ['POST', '/requisitions/:id/actions/:action', 'requisitions.act', p('purchase.requisition.read'), requisitions.act],
    [
      'GET',
      '/requisitions/:id/delete',
      'requisitions.delete',
      p('purchase.requisition.update'),
      requisitions.confirmDelete,
    ],
    [
      'POST',
      '/requisitions/:id/delete',
      'requisitions.destroy',
      p('purchase.requisition.update'),
      requisitions.destroy,
    ],
    ['GET', '/rfqs', 'rfqs.index', p('purchase.rfq.read'), rfqs.index],
    ['GET', '/rfqs/new', 'rfqs.new', p('purchase.rfq.create'), rfqs.create],
    ['POST', '/rfqs', 'rfqs.store', p('purchase.rfq.create'), rfqs.store],
    ['GET', '/rfqs/:id/pdf/:supplierId', 'rfqs.pdf', p('purchase.rfq.read'), rfqs.pdf],
    ['GET', '/rfqs/:id', 'rfqs.show', p('purchase.rfq.read'), rfqs.show],
    ['POST', '/rfqs/:id', 'rfqs.update', p('purchase.rfq.create'), rfqs.update],
    // Gönder, teklif gir, kazanan seç, iptal; asıl yetki komutta denetlenir.
    ['POST', '/rfqs/:id/actions/:action', 'rfqs.act', p('purchase.rfq.read'), rfqs.act],
    ['GET', '/to-buy', 'pool.index', p('purchase.order.create'), pool.index],
    ['POST', '/to-buy', 'pool.order', p('purchase.order.create'), pool.order],
    ['POST', '/to-buy/rfq', 'pool.rfq', p('purchase.rfq.create'), pool.rfq],
    ['GET', '/billing', 'billing.index', p('purchase.order.read'), billing.index],
    ['POST', '/billing', 'billing.bill', p('purchase.order.read'), billing.bill],
    ['GET', '/agreements', 'agreements.index', p('purchase.agreement.read'), agreements.index],
    ['GET', '/agreements/new', 'agreements.new', p('purchase.agreement.manage'), agreements.create],
    ['POST', '/agreements', 'agreements.store', p('purchase.agreement.manage'), agreements.store],
    ['GET', '/agreements/:id', 'agreements.show', p('purchase.agreement.read'), agreements.show],
    ['POST', '/agreements/:id', 'agreements.update', p('purchase.agreement.manage'), agreements.update],
    // Etkinleştir, iptal, sil, siparişe çek; asıl yetki komutta denetlenir.
    ['POST', '/agreements/:id/actions/:action', 'agreements.act', p('purchase.agreement.read'), agreements.act],
    ['GET', '/reorder-suggestions', 'reorder.index', p('purchase.requisition.read'), reorder.index],
    ['POST', '/reorder-suggestions/:id/dismiss', 'reorder.dismiss', p('purchase.requisition.update'), reorder.dismiss],
    ['GET', '/match-exceptions', 'match.index', p('purchase.order.read'), match.index],
    ['POST', '/match-exceptions/:id/resolve', 'match.resolve', p('purchase.match.resolve'), match.resolve],
    ['GET', '/reports', 'reports.index', p('purchase.report.read'), reports.index],
    ['GET', '/supplier-scores', 'scores.index', p('purchase.supplier-score.read'), (ctx) => scores.index(ctx)],
    ['POST', '/supplier-scores/rebuild', 'scores.rebuild', p('purchase.settings.manage'), scores.rebuild],
    ['GET', '/supplier-scores/:supplierId', 'scores.show', p('purchase.supplier-score.read'), scores.show],
    ['GET', '/orders/export', 'orders.export', p('purchase.order.export'), orders.exportOrders],
    ['GET', '/orders', 'orders.index', p('purchase.order.read'), orders.index],
    ['GET', '/orders/new', 'orders.new', p('purchase.order.create'), orders.create],
    ['POST', '/orders', 'orders.store', p('purchase.order.create'), orders.store],
    ['GET', '/orders/:id/pdf', 'orders.pdf', p('purchase.order.read'), orders.pdf],
    ['GET', '/orders/:id', 'orders.show', p('purchase.order.read'), orders.show],
    ['POST', '/orders/:id', 'orders.update', p('purchase.order.update'), orders.update],
    ['POST', '/orders/:id/lines', 'orders.lines.store', p('purchase.order.update'), orders.addLine],
    ['POST', '/orders/:id/lines/:lineId/delete', 'orders.lines.remove', p('purchase.order.update'), orders.removeLine],
    // Süreç düğmeleri; asıl yetki komutta denetlenir (onayla, kapat, iptal ayrı izinlerdir).
    ['POST', '/orders/:id/actions/:action', 'orders.act', p('purchase.order.read'), orders.act],
    ['GET', '/orders/:id/delete', 'orders.delete', p('purchase.order.delete'), orders.confirmDelete],
    ['POST', '/orders/:id/delete', 'orders.destroy', p('purchase.order.delete'), orders.destroy],
    ['GET', '/supplier-prices', 'supplier-prices.index', p('purchase.supplier-price.read'), supplierPrices.index],
    ['GET', '/supplier-prices/new', 'supplier-prices.new', p('purchase.supplier-price.manage'), supplierPrices.create],
    ['POST', '/supplier-prices', 'supplier-prices.store', p('purchase.supplier-price.manage'), supplierPrices.store],
    ['GET', '/supplier-prices/:id', 'supplier-prices.show', p('purchase.supplier-price.read'), supplierPrices.show],
    [
      'POST',
      '/supplier-prices/:id',
      'supplier-prices.update',
      p('purchase.supplier-price.manage'),
      supplierPrices.update,
    ],
    [
      'GET',
      '/supplier-prices/:id/delete',
      'supplier-prices.delete',
      p('purchase.supplier-price.manage'),
      supplierPrices.confirmDelete,
    ],
    [
      'POST',
      '/supplier-prices/:id/delete',
      'supplier-prices.destroy',
      p('purchase.supplier-price.manage'),
      supplierPrices.destroy,
    ],
    ['GET', '/imports', 'imports.index', p('purchase.import.read'), imports.index],
    ['GET', '/imports/new', 'imports.new', p('purchase.import.manage'), imports.create],
    ['POST', '/imports', 'imports.store', p('purchase.import.manage'), imports.store],
    ['GET', '/imports/:id', 'imports.show', p('purchase.import.read'), imports.show],
    ['POST', '/imports/:id', 'imports.update', p('purchase.import.manage'), imports.update],
    ['POST', '/imports/:id/orders', 'imports.add-order', p('purchase.import.manage'), imports.addOrder],
    ['POST', '/imports/:id/lines/:lineId/delete', 'imports.remove-line', p('purchase.import.manage'), imports.removeLine],
    ['POST', '/imports/:id/costs', 'imports.add-cost', p('purchase.import.manage'), imports.addCost],
    ['POST', '/imports/:id/costs/:costId/delete', 'imports.remove-cost', p('purchase.import.manage'), imports.removeCost],
    ['POST', '/imports/:id/allocate', 'imports.allocate', p('purchase.import.allocate'), imports.act('allocate')],
    ['POST', '/imports/:id/undo', 'imports.undo', p('purchase.import.allocate'), imports.act('undo')],
    ['POST', '/imports/:id/delete', 'imports.destroy', p('purchase.import.manage'), imports.destroy],
    ['GET', '/returns', 'returns.index', p('purchase.return.read'), returns.index],
    ['GET', '/returns/new', 'returns.new', p('purchase.return.create'), returns.create],
    ['POST', '/returns', 'returns.store', p('purchase.return.create'), returns.store],
    ['GET', '/returns/:id', 'returns.show', p('purchase.return.read'), returns.show],
    ['POST', '/returns/:id', 'returns.update', p('purchase.return.create'), returns.update],
    ['POST', '/returns/:id/actions/:action', 'returns.act', p('purchase.return.read'), returns.act],
    ['GET', '/returns/:id/delete', 'returns.delete', p('purchase.return.create'), returns.confirmDelete],
    ['POST', '/returns/:id/delete', 'returns.destroy', p('purchase.return.create'), returns.destroy],
    ['GET', '/settings', 'settings.show', p('purchase.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('purchase.settings.manage'), settings.update],
    // atlas:routes
    // Satın alma menüsünden başka modüllerin ekranlarına kısayollar; hedef ekran kendi iznini denetler.
    ...SHORTCUTS.map(([name, to, permission]): [Method, string, string, RouteAccess, Handler] => [
      'GET',
      `/go/${name}`,
      `go.${name}`,
      p(permission),
      () => Promise.resolve(respond.redirect(to, 302)),
    ]),
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
