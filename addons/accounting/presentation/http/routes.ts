import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as accounts from './controllers/accounts.controller.ts'
import * as periods from './controllers/periods.controller.ts'
import * as entries from './controllers/entries.controller.ts'
import * as mapping from './controllers/mapping.controller.ts'
import * as postings from './controllers/postings.controller.ts'
import * as costCenters from './controllers/cost-centers.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as vatOffsets from './controllers/vat-offsets.controller.ts'
// atlas:imports

/** Genel muhasebe ekranları: /accounting/... (Modül Kitapçığı accounting, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission: `accounting.${permission}` })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('workspace.read'), workspace.index],
    ['GET', '/accounts', 'accounts.index', p('account.read'), accounts.index],
    // /:id'den önce: sabit yol parametreli yola takılmasın.
    ['GET', '/accounts/new', 'accounts.new', p('account.manage'), accounts.create],
    ['POST', '/accounts', 'accounts.store', p('account.manage'), accounts.store],
    ['GET', '/accounts/:id', 'accounts.show', p('account.read'), accounts.show],
    ['POST', '/accounts/:id', 'accounts.update', p('account.manage'), accounts.update],
    ['POST', '/accounts/:id/delete', 'accounts.destroy', p('account.manage'), accounts.destroy],
    ['GET', '/periods', 'periods.index', p('workspace.read'), periods.index],
    ['POST', '/fiscal-years', 'years.store', p('settings.manage'), periods.openYear],
    ['POST', '/fiscal-years/:id/cost-set', 'years.cost-set', p('settings.manage'), periods.changeCostSet],
    ['POST', '/periods/:id/lock', 'periods.lock', p('period.lock'), periods.lock],
    ['POST', '/periods/:id/reopen', 'periods.reopen', p('period.reopen'), periods.reopen],
    ['GET', '/entries', 'entries.index', p('entry.read'), entries.index],
    ['GET', '/reversals', 'reversals.index', p('entry.read'), entries.reversals],
    ['GET', '/entries/new', 'entries.new', p('entry.create'), entries.create],
    ['POST', '/entries', 'entries.store', p('entry.create'), entries.store],
    ['GET', '/entries/:id', 'entries.show', p('entry.read'), entries.show],
    ['POST', '/entries/:id', 'entries.update', p('entry.create'), entries.update],
    // Kesinleştir, ters kaydet ve taslak sil; asıl yetki komutta denetlenir.
    ['POST', '/entries/:id/actions/:action', 'entries.act', p('entry.read'), entries.act],
    ['GET', '/mapping-rules', 'mapping.index', p('mapping.manage'), mapping.index],
    ['GET', '/mapping-rules/new', 'mapping.new', p('mapping.manage'), mapping.create],
    ['POST', '/mapping-rules', 'mapping.store', p('mapping.manage'), mapping.store],
    ['POST', '/mapping-rules/defaults', 'mapping.defaults', p('mapping.manage'), mapping.defaults],
    ['GET', '/mapping-rules/:id', 'mapping.show', p('mapping.manage'), mapping.show],
    ['POST', '/mapping-rules/:id', 'mapping.update', p('mapping.manage'), mapping.update],
    ['POST', '/mapping-rules/:id/delete', 'mapping.destroy', p('mapping.manage'), mapping.destroy],
    ['GET', '/posting-events', 'postings.index', p('entry.read'), postings.index],
    ['POST', '/posting-events/reprocess', 'postings.reprocess-all', p('mapping.manage'), postings.reprocessAll],
    ['GET', '/posting-events/:id', 'postings.show', p('entry.read'), postings.show],
    ['POST', '/posting-events/:id/reprocess', 'postings.reprocess', p('mapping.manage'), postings.reprocess],
    ['POST', '/posting-events/:id/skip', 'postings.skip', p('mapping.manage'), postings.skip],
    ['GET', '/journal-book', 'reports.journal', p('report.read'), reports.journal],
    ['GET', '/journal-book/export', 'reports.journal-export', p('report.read'), reports.journalExport],
    ['GET', '/general-ledger', 'reports.ledger', p('report.read'), reports.ledger],
    ['GET', '/general-ledger/export', 'reports.ledger-export', p('report.read'), reports.ledgerExport],
    ['GET', '/account-statement', 'reports.statement', p('report.read'), reports.statement],
    ['GET', '/account-statement/export', 'reports.statement-export', p('report.read'), reports.statementExport],
    ['GET', '/trial-balance', 'reports.trial', p('report.read'), reports.trial],
    ['GET', '/trial-balance/export', 'reports.trial-export', p('report.read'), reports.trialExport],
    ['GET', '/vat-offsets', 'vat-offsets.index', p('vat.manage'), vatOffsets.index],
    ['GET', '/vat-offsets/:id', 'vat-offsets.show', p('vat.manage'), vatOffsets.show],
    ['POST', '/vat-offsets/:id/create', 'vat-offsets.create', p('vat.manage'), vatOffsets.create],
    ['POST', '/vat-offsets/:id/cancel', 'vat-offsets.cancel', p('vat.manage'), vatOffsets.cancel],
    ['GET', '/cost-centers', 'cost-centers.index', p('account.read'), costCenters.index],
    ['GET', '/cost-centers/new', 'cost-centers.new', p('account.manage'), costCenters.create],
    ['POST', '/cost-centers', 'cost-centers.store', p('account.manage'), costCenters.store],
    ['GET', '/cost-centers/:id', 'cost-centers.show', p('account.read'), costCenters.show],
    ['POST', '/cost-centers/:id', 'cost-centers.update', p('account.manage'), costCenters.update],
    ['POST', '/cost-centers/:id/delete', 'cost-centers.destroy', p('account.manage'), costCenters.destroy],
    ['GET', '/settings', 'settings.show', p('settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('settings.manage'), settings.update],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
