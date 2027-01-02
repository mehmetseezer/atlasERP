import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetAccount, GetPeriodClose, GetTaxFiling, GetFiscalYear, GetJournalEntry, GetPostingEvent, GetRecurringEntry, GetVatReturn } from '../../contracts/index.ts'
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
import * as statements from './controllers/statements.controller.ts'
import * as yearEnd from './controllers/year-end.controller.ts'
import * as vatReturns from './controllers/vat-returns.controller.ts'
import * as recurring from './controllers/recurring.controller.ts'
import * as costCenterReport from './controllers/cost-center-report.controller.ts'
import * as periodClose from './controllers/period-close.controller.ts'
import * as reconciliation from './controllers/reconciliation.controller.ts'
import * as taxCalendar from './controllers/tax-calendar.controller.ts'
import * as opening from './controllers/opening.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'accounts.index': {},
  'entries.index': { mine: true, open: true },
  'reversals.index': {},
  'mapping.index': {},
  'postings.index': {},
  'vat-offsets.index': {},
  'year-end.index': {},
  'cost-centers.index': {},
  'vat-returns.index': {},
  'recurring.index': {},
  'tax-calendar.index': {},
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'accounts.show': { type: 'accounting.account', read: GetAccount, edit: 'accounting.account.manage' },
  'entries.show': { type: 'accounting.entry', read: GetJournalEntry, edit: 'accounting.entry.create' },
  'postings.show': { type: 'accounting.posting-event', read: GetPostingEvent, edit: 'accounting.entry.create' },
  'year-end.show': { type: 'accounting.fiscal-year', read: GetFiscalYear, edit: 'accounting.year.close' },
  'recurring.show': { type: 'accounting.recurring-entry', read: GetRecurringEntry, edit: 'accounting.entry.create' },
  'vat-returns.show': { type: 'accounting.vat-return', read: GetVatReturn, edit: 'accounting.vat.manage' },
  'periods.show': { type: 'accounting.period', read: GetPeriodClose, edit: 'accounting.period.lock' },
  'tax-calendar.show': { type: 'accounting.tax-filing', read: GetTaxFiling, edit: 'accounting.vat.manage' },
  // atlas:records
}

/** Genel muhasebe ekranları: /accounting/... (Modül Kitapçığı accounting, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('accounting.workspace.read'), workspace.index],
    ['GET', '/accounts', 'accounts.index', p('accounting.account.read'), accounts.index],
    // /:id'den önce: sabit yol parametreli yola takılmasın.
    ['GET', '/accounts/new', 'accounts.new', p('accounting.account.manage'), accounts.create],
    ['POST', '/accounts', 'accounts.store', p('accounting.account.manage'), accounts.store],
    ['GET', '/accounts/:id', 'accounts.show', p('accounting.account.read'), accounts.show],
    ['POST', '/accounts/:id', 'accounts.update', p('accounting.account.manage'), accounts.update],
    ['POST', '/accounts/:id/delete', 'accounts.destroy', p('accounting.account.manage'), accounts.destroy],
    ['GET', '/periods', 'periods.index', p('accounting.workspace.read'), periods.index],
    ['POST', '/fiscal-years', 'years.store', p('accounting.settings.manage'), periods.openYear],
    ['POST', '/fiscal-years/:id/cost-set', 'years.cost-set', p('accounting.settings.manage'), periods.changeCostSet],
    ['POST', '/periods/:id/lock', 'periods.lock', p('accounting.period.lock'), periods.lock],
    ['POST', '/periods/:id/reopen', 'periods.reopen', p('accounting.period.reopen'), periods.reopen],
    ['GET', '/entries', 'entries.index', p('accounting.entry.read'), entries.index],
    ['GET', '/reversals', 'reversals.index', p('accounting.entry.read'), entries.reversals],
    ['GET', '/entries/new', 'entries.new', p('accounting.entry.create'), entries.create],
    ['POST', '/entries', 'entries.store', p('accounting.entry.create'), entries.store],
    ['GET', '/entries/:id', 'entries.show', p('accounting.entry.read'), entries.show],
    ['POST', '/entries/:id', 'entries.update', p('accounting.entry.create'), entries.update],
    // Kesinleştir, ters kaydet ve taslak sil; asıl yetki komutta denetlenir.
    ['POST', '/entries/:id/actions/:action', 'entries.act', p('accounting.entry.read'), entries.act],
    ['GET', '/mapping-rules', 'mapping.index', p('accounting.mapping.manage'), mapping.index],
    ['GET', '/mapping-rules/new', 'mapping.new', p('accounting.mapping.manage'), mapping.create],
    ['POST', '/mapping-rules', 'mapping.store', p('accounting.mapping.manage'), mapping.store],
    ['POST', '/mapping-rules/defaults', 'mapping.defaults', p('accounting.mapping.manage'), mapping.defaults],
    ['GET', '/mapping-rules/:id', 'mapping.show', p('accounting.mapping.manage'), mapping.show],
    ['POST', '/mapping-rules/:id', 'mapping.update', p('accounting.mapping.manage'), mapping.update],
    ['POST', '/mapping-rules/:id/delete', 'mapping.destroy', p('accounting.mapping.manage'), mapping.destroy],
    ['GET', '/posting-events', 'postings.index', p('accounting.entry.read'), postings.index],
    [
      'POST',
      '/posting-events/reprocess',
      'postings.reprocess-all',
      p('accounting.mapping.manage'),
      postings.reprocessAll,
    ],
    ['GET', '/posting-events/:id', 'postings.show', p('accounting.entry.read'), postings.show],
    ['POST', '/posting-events/:id/reprocess', 'postings.reprocess', p('accounting.mapping.manage'), postings.reprocess],
    ['POST', '/posting-events/:id/skip', 'postings.skip', p('accounting.mapping.manage'), postings.skip],
    ['GET', '/journal-book', 'reports.journal', p('accounting.report.read'), reports.journal],
    ['GET', '/journal-book/export', 'reports.journal-export', p('accounting.report.read'), reports.journalExport],
    ['GET', '/general-ledger', 'reports.ledger', p('accounting.report.read'), reports.ledger],
    ['GET', '/general-ledger/export', 'reports.ledger-export', p('accounting.report.read'), reports.ledgerExport],
    ['GET', '/account-statement', 'reports.statement', p('accounting.report.read'), reports.statement],
    [
      'GET',
      '/account-statement/export',
      'reports.statement-export',
      p('accounting.report.read'),
      reports.statementExport,
    ],
    ['GET', '/trial-balance', 'reports.trial', p('accounting.report.read'), reports.trial],
    ['GET', '/trial-balance/export', 'reports.trial-export', p('accounting.report.read'), reports.trialExport],
    ['GET', '/balance-sheet', 'reports.balance-sheet', p('accounting.report.read'), statements.balanceSheet],
    ['GET', '/balance-sheet/export', 'reports.balance-sheet-export', p('accounting.report.read'), statements.balanceSheetExport],
    ['GET', '/income-statement', 'reports.income-statement', p('accounting.report.read'), statements.incomeStatement],
    ['GET', '/income-statement/export', 'reports.income-statement-export', p('accounting.report.read'), statements.incomeStatementExport],
    ['GET', '/year-end', 'year-end.index', p('accounting.year.close'), yearEnd.index],
    ['GET', '/year-end/:id', 'year-end.show', p('accounting.year.close'), yearEnd.show],
    ['POST', '/year-end/:id/close', 'year-end.close', p('accounting.year.close'), yearEnd.close],
    ['POST', '/year-end/:id/reopen', 'year-end.reopen', p('accounting.year.close'), yearEnd.reopen],
    ['GET', '/vat-offsets', 'vat-offsets.index', p('accounting.vat.manage'), vatOffsets.index],
    ['GET', '/vat-offsets/:id', 'vat-offsets.show', p('accounting.vat.manage'), vatOffsets.show],
    ['POST', '/vat-offsets/:id/create', 'vat-offsets.create', p('accounting.vat.manage'), vatOffsets.create],
    ['POST', '/vat-offsets/:id/cancel', 'vat-offsets.cancel', p('accounting.vat.manage'), vatOffsets.cancel],
    ['GET', '/cost-centers', 'cost-centers.index', p('accounting.account.read'), costCenters.index],
    ['GET', '/cost-centers/new', 'cost-centers.new', p('accounting.account.manage'), costCenters.create],
    ['POST', '/cost-centers', 'cost-centers.store', p('accounting.account.manage'), costCenters.store],
    ['GET', '/cost-centers/:id', 'cost-centers.show', p('accounting.account.read'), costCenters.show],
    ['POST', '/cost-centers/:id', 'cost-centers.update', p('accounting.account.manage'), costCenters.update],
    ['POST', '/cost-centers/:id/delete', 'cost-centers.destroy', p('accounting.account.manage'), costCenters.destroy],
    ['GET', '/settings', 'settings.show', p('accounting.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('accounting.settings.manage'), settings.update],
    ['GET', '/vat-returns', 'vat-returns.index', p('accounting.vat.manage'), vatReturns.index],
    ['GET', '/vat-returns/:id', 'vat-returns.show', p('accounting.vat.manage'), vatReturns.show],
    ['GET', '/vat-returns/:id/export', 'vat-returns.export', p('accounting.vat.manage'), vatReturns.exportCsv],
    ['POST', '/vat-returns/:id/carried', 'vat-returns.carried', p('accounting.vat.manage'), vatReturns.saveCarried],
    ['POST', '/vat-returns/:id/adjustments', 'vat-returns.adjust', p('accounting.vat.manage'), vatReturns.addAdjustment],
    ['POST', '/vat-returns/:id/adjustments/:index/delete', 'vat-returns.unadjust', p('accounting.vat.manage'), vatReturns.removeAdjustment],
    ['POST', '/vat-returns/:id/finalize', 'vat-returns.finalize', p('accounting.vat.manage'), vatReturns.finalize],
    ['POST', '/vat-returns/:id/reopen', 'vat-returns.reopen', p('accounting.vat.manage'), vatReturns.reopen],
    ['GET', '/recurring', 'recurring.index', p('accounting.entry.read'), recurring.index],
    ['GET', '/recurring/new', 'recurring.new', p('accounting.entry.create'), recurring.create],
    ['POST', '/recurring', 'recurring.store', p('accounting.entry.create'), recurring.store],
    ['POST', '/recurring/run', 'recurring.run', p('accounting.entry.post'), recurring.run],
    ['GET', '/recurring/:id', 'recurring.show', p('accounting.entry.read'), recurring.show],
    ['POST', '/recurring/:id/stop', 'recurring.stop', p('accounting.entry.create'), recurring.stop],
    ['POST', '/recurring/:id/delete', 'recurring.destroy', p('accounting.entry.create'), recurring.destroy],
    ['GET', '/cost-center-report', 'reports.cost-centers', p('accounting.report.read'), costCenterReport.show],
    ['GET', '/cost-center-report/export', 'reports.cost-centers-export', p('accounting.report.read'), costCenterReport.exportCsv],
    ['GET', '/periods/:id', 'periods.show', p('accounting.report.read'), periodClose.show],
    ['GET', '/reconciliation', 'reports.reconciliation', p('accounting.report.read'), reconciliation.show],
    ['GET', '/tax-calendar', 'tax-calendar.index', p('accounting.vat.manage'), taxCalendar.index],
    ['GET', '/tax-calendar/:id', 'tax-calendar.show', p('accounting.vat.manage'), taxCalendar.show],
    ['POST', '/tax-calendar/:id', 'tax-calendar.save', p('accounting.vat.manage'), taxCalendar.save],
    ['POST', '/tax-calendar/:id/file', 'tax-calendar.file', p('accounting.vat.manage'), taxCalendar.file],
    ['POST', '/tax-calendar/:id/reopen', 'tax-calendar.reopen', p('accounting.vat.manage'), taxCalendar.reopen],
    ['GET', '/opening-balances', 'opening.new', p('accounting.entry.create'), opening.create],
    ['POST', '/opening-balances', 'opening.store', p('accounting.entry.create'), opening.store],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name], ...(name === 'opening.store' ? { uploads: true } : {}) })
}
