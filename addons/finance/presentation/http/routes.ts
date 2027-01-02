import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetBalanceLetter, GetBankAccount, GetBankStatement, GetCashEntry, GetCashbox, GetFxRevaluation, GetInstrument, GetInstrumentSlip, GetInvoice, GetPayment, GetPartnerAccount, GetPaymentRun, GetPlannedPayment, GetVendorBill } from '../../contracts/index.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as ledger from './controllers/ledger.controller.ts'
import { invoiceController, returnsExport, returnsIndex } from './controllers/invoices.controller.ts'
import { paymentController } from './controllers/payments.controller.ts'
import * as treasury from './controllers/treasury.controller.ts'
import * as instruments from './controllers/instruments.controller.ts'
import * as paymentRequests from './controllers/payment-requests.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as letters from './controllers/balance-letters.controller.ts'
import * as bank from './controllers/bank.controller.ts'
import * as paymentRuns from './controllers/payment-runs.controller.ts'
import * as fx from './controllers/fx.controller.ts'
import * as collections from './controllers/collections.controller.ts'
import * as payables from './controllers/payables.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'cash-entries.index': { mine: true, open: true },
  'invoices.index': { mine: true, open: true },
  'bills.index': { mine: true, open: true },
  'receipts.index': { mine: true, open: true },
  'payments.index': { mine: true, open: true },
  'cashboxes.index': {},
  'bank-accounts.index': {},
  'instruments.index': { mine: true, open: true },
  'issued-instruments.index': { mine: true, open: true },
  'instrument-slips.index': { mine: true, open: true },
  'balance-letters.index': {},
  'payment-runs.index': {},
  'planned-payments.index': {},
  'fx-revaluations.index': {},
  'bank-statements.index': {},
  'bank-rules.index': {},
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'invoices.show': { type: 'finance.invoice', read: GetInvoice, edit: 'finance.invoice.update' },
  'bills.show': { type: 'finance.invoice', read: GetVendorBill, edit: 'finance.vendor-bill.create' },
  'receipts.show': { type: 'finance.payment', read: GetPayment, edit: 'finance.payment.create' },
  'payments.show': { type: 'finance.payment', read: GetPayment, edit: 'finance.payment.create' },
  'cashboxes.show': { type: 'finance.cashbox', read: GetCashbox, edit: 'finance.cash.manage' },
  'bank-accounts.show': { type: 'finance.bank-account', read: GetBankAccount, edit: 'finance.bank.manage' },
  'cash-entries.show': { type: 'finance.cash-entry', read: GetCashEntry, edit: ['finance.cash.manage', 'finance.bank.manage'] },
  'instruments.show': { type: 'finance.instrument', read: GetInstrument, edit: 'finance.instrument.manage' },
  'issued-instruments.show': { type: 'finance.instrument', read: GetInstrument, edit: 'finance.instrument.manage' },
  'instrument-slips.show': { type: 'finance.instrument-slip', read: GetInstrumentSlip, edit: 'finance.instrument.manage' },
  'balance-letters.show': { type: 'finance.balance-letter', read: GetBalanceLetter, edit: 'finance.balance-letter.manage', messages: { permission: 'finance.balance-letter.manage', email: 'partnerEmail' } },
  'bank-statements.show': { type: 'finance.bank-statement', read: GetBankStatement, edit: 'finance.bank.reconcile' },
  'fx-revaluations.show': { type: 'finance.fx-revaluation', read: GetFxRevaluation, edit: 'finance.fx.manage' },
  'payment-runs.show': { type: 'finance.payment-run', read: GetPaymentRun, edit: 'finance.payment.create' },
  'partners.show': { type: 'finance.partner', read: GetPartnerAccount, edit: 'finance.collection.manage', messages: { permission: 'finance.collection.manage', email: 'email' } },
  'planned-payments.show': { type: 'finance.planned-payment', read: GetPlannedPayment, edit: 'finance.planned-payment.manage' },
  // atlas:records
}

/** Dosya kabul eden yollar */
const UPLOADS: ReadonlySet<string> = new Set(['bank-statements.import'])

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
    ['POST', `/${prefix}/:id/return-lines`, `${prefix}.return-lines`, p(perm.update), c.saveReturn],
    ['POST', `/${prefix}/:id/lines/:lineId/delete`, `${prefix}.lines.remove`, p(perm.update), c.removeLine],
    // Kesinleştir, iptal ve iade açma; asıl yetki komutta denetlenir.
    ['POST', `/${prefix}/:id/actions/:action`, `${prefix}.act`, p(perm.read), c.act],
    ['GET', `/${prefix}/:id/delete`, `${prefix}.delete`, p(perm.delete), c.confirmDelete],
    ['POST', `/${prefix}/:id/delete`, `${prefix}.destroy`, p(perm.delete), c.destroy],
  ]
  const payments = (
    prefix: string,
    c: ReturnType<typeof paymentController>
  ): Array<[Method, string, string, RouteAccess, Handler]> => [
    ['GET', `/${prefix}/export`, `${prefix}.export`, p('finance.payment.read'), c.exportList],
    ['GET', `/${prefix}`, `${prefix}.index`, p('finance.payment.read'), c.index],
    ['GET', `/${prefix}/new`, `${prefix}.new`, p('finance.payment.create'), c.create],
    ['POST', `/${prefix}`, `${prefix}.store`, p('finance.payment.create'), c.store],
    ['GET', `/${prefix}/:id`, `${prefix}.show`, p('finance.payment.read'), c.show],
    ['POST', `/${prefix}/:id`, `${prefix}.update`, p('finance.payment.create'), c.update],
    // Kesinleştir, iptal ve taslak silme; asıl yetki komutta denetlenir.
    ['POST', `/${prefix}/:id/actions/:action`, `${prefix}.act`, p('finance.payment.read'), c.act],
    ['POST', `/${prefix}/:id/settlements/:settlementId/undo`, `${prefix}.undo`, p('finance.payment.post'), c.undo],
  ]
  const accounts = (
    prefix: string,
    c: ReturnType<typeof treasury.accountController>,
    perm: 'cash' | 'bank'
  ): Array<[Method, string, string, RouteAccess, Handler]> => [
    ['GET', `/${prefix}`, `${prefix}.index`, p(`finance.${perm}.read`), c.index],
    ['GET', `/${prefix}/new`, `${prefix}.new`, p(`finance.${perm}.manage`), c.create],
    ['POST', `/${prefix}`, `${prefix}.store`, p(`finance.${perm}.manage`), c.store],
    ['GET', `/${prefix}/:id`, `${prefix}.show`, p(`finance.${perm}.read`), c.show],
    ['POST', `/${prefix}/:id`, `${prefix}.update`, p(`finance.${perm}.manage`), c.update],
  ]
  const papers = (
    prefix: string,
    c: ReturnType<typeof instruments.instrumentController>
  ): Array<[Method, string, string, RouteAccess, Handler]> => [
    ['GET', `/${prefix}/export`, `${prefix}.export`, p('finance.instrument.read'), c.exportList],
    ['GET', `/${prefix}`, `${prefix}.index`, p('finance.instrument.read'), c.index],
    ['GET', `/${prefix}/:id`, `${prefix}.show`, p('finance.instrument.read'), c.show],
  ]
  const reconcile = p('finance.bank.reconcile')
  const slip = p('finance.instrument.manage')
  // Fişin yetkisi dokunduğu hesaba göredir (kasa ya da banka); komut ve sorgu denetler.
  const entry = p('finance.workspace.read')
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('finance.workspace.read'), workspace.index],
    ...documents('invoices', invoiceController('sales'), {
      read: 'finance.invoice.read',
      create: 'finance.invoice.create',
      update: 'finance.invoice.update',
      delete: 'finance.invoice.delete',
      export: 'finance.invoice.export',
    }),
    ...documents('bills', invoiceController('purchase'), {
      read: 'finance.vendor-bill.read',
      create: 'finance.vendor-bill.create',
      update: 'finance.vendor-bill.create',
      delete: 'finance.vendor-bill.create',
      export: 'finance.vendor-bill.read',
    }),
    // İki tarafın ortak listesi: satırlar rolün fatura izinlerine göre süzülür.
    ['GET', '/returns', 'returns.index', p('finance.workspace.read'), returnsIndex],
    ['GET', '/returns/export', 'returns.export', p('finance.workspace.read'), returnsExport],
    ['GET', '/aging', 'aging.index', p('finance.ledger.read'), ledger.aging],
    ['GET', '/aging/export', 'aging.export', p('finance.ledger.read'), ledger.agingExport],
    ['GET', '/partners/export', 'partners.export', p('finance.ledger.read'), ledger.exportList],
    ['GET', '/partners', 'partners.index', p('finance.ledger.read'), ledger.index],
    ['GET', '/partners/:id', 'partners.show', p('finance.ledger.read'), ledger.show],
    ['GET', '/partners/:id/export', 'partners.statement-export', p('finance.ledger.read'), ledger.statementExport],
    ['GET', '/partners/:id/open-items-pdf', 'partners.open-items-pdf', p('finance.ledger.read'), ledger.openItemsPdf],
    ['POST', '/partners/:id/notes', 'partners.note', p('finance.collection.manage'), ledger.addNote],
    ['POST', '/partners/:id/reminder', 'partners.reminder', p('finance.collection.manage'), ledger.sendReminder],
    ['GET', '/collections', 'collections.index', p('finance.ledger.read'), collections.index],
    ['GET', '/payables', 'payables.index', p('finance.payment.read'), payables.index],
    ['GET', '/planned-payments', 'planned-payments.index', p('finance.payment.read'), payables.plannedIndex],
    ['GET', '/planned-payments/new', 'planned-payments.new', p('finance.planned-payment.manage'), payables.plannedNew],
    ['POST', '/planned-payments', 'planned-payments.store', p('finance.planned-payment.manage'), payables.plannedStore],
    ['GET', '/planned-payments/:id', 'planned-payments.show', p('finance.payment.read'), payables.plannedShow],
    ['POST', '/planned-payments/:id', 'planned-payments.update', p('finance.planned-payment.manage'), payables.plannedUpdate],
    ['POST', '/planned-payments/:id/actions/:action', 'planned-payments.act', p('finance.planned-payment.manage'), payables.plannedAct],
    ['POST', '/partners/:id/settle', 'partners.settle', p('finance.payment.post'), ledger.settle],
    ['POST', '/partners/:id/match', 'partners.match', p('finance.payment.post'), ledger.match],
    ['POST', '/partners/:id/settlements/:settlementId/undo', 'partners.undo', p('finance.payment.post'), ledger.undo],
    ...payments('receipts', paymentController('in')),
    ...payments('payments', paymentController('out')),
    ...accounts('cashboxes', treasury.accountController('cashbox'), 'cash'),
    ...accounts('bank-accounts', treasury.accountController('bank'), 'bank'),
    ['GET', '/payment-requests', 'payment-requests.index', p('finance.payment-request.read'), paymentRequests.index],
    ['POST', '/payment-requests/pay', 'payment-requests.pay', p('finance.payment-request.pay'), paymentRequests.pay],
    ['GET', '/cash-entries', 'cash-entries.index', entry, treasury.entries],
    ['GET', '/cash-entries/new', 'cash-entries.new', entry, treasury.entryNew],
    ['POST', '/cash-entries', 'cash-entries.store', entry, treasury.entryStore],
    ['GET', '/cash-entries/:id', 'cash-entries.show', entry, treasury.entryShow],
    ['POST', '/cash-entries/:id', 'cash-entries.update', entry, treasury.entryUpdate],
    ['POST', '/cash-entries/:id/actions/:action', 'cash-entries.act', entry, treasury.entryAct],
    ...papers('instruments', instruments.instrumentController('received')),
    ...papers('issued-instruments', instruments.instrumentController('issued')),
    ['GET', '/instrument-slips', 'instrument-slips.index', p('finance.instrument.read'), instruments.slips],
    ['GET', '/instrument-slips/new', 'instrument-slips.new', slip, instruments.slipNew],
    ['POST', '/instrument-slips', 'instrument-slips.store', slip, instruments.slipStore],
    ['GET', '/instrument-slips/:id', 'instrument-slips.show', p('finance.instrument.read'), instruments.slipShow],
    ['POST', '/instrument-slips/:id', 'instrument-slips.update', slip, instruments.slipUpdate],
    ['POST', '/instrument-slips/:id/lines', 'instrument-slips.lines.store', slip, instruments.slipSaveLine],
    ['POST', '/instrument-slips/:id/lines/:lineId/delete', 'instrument-slips.lines.remove', slip, instruments.slipRemoveLine],
    ['POST', '/instrument-slips/:id/instruments', 'instrument-slips.choose', slip, instruments.slipChoose],
    ['POST', '/instrument-slips/:id/actions/:action', 'instrument-slips.act', slip, instruments.slipAct],
    ['GET', '/reports/instruments', 'reports.instruments', p('finance.instrument.read'), instruments.maturity],
    ['GET', '/reports/vat', 'reports.vat', p('finance.report.read'), reports.vat],
    ['GET', '/reports/vat/export', 'reports.vat-export', p('finance.report.read'), reports.vatExport],
    ['GET', '/reports/turnover', 'reports.turnover', p('finance.report.read'), reports.turnover],
    ['GET', '/reports/turnover/export', 'reports.turnover-export', p('finance.report.read'), reports.turnoverExport],
    ['GET', '/reports/cash', 'reports.cash', p('finance.cash.read'), reports.cash],
    ['GET', '/reports/cash/export', 'reports.cash-export', p('finance.cash.read'), reports.cashExport],
    ['POST', '/reports/cash/close', 'reports.cash-close', p('finance.cash.manage'), reports.closeDay],
    ['GET', '/reports/dispatches', 'reports.dispatches', p('finance.invoice.read'), reports.dispatches],
    ['GET', '/settings', 'settings.show', p('finance.settings.manage'), treasury.settingsShow],
    ['POST', '/settings', 'settings.update', p('finance.settings.manage'), treasury.settingsUpdate],
    ['GET', '/balance-letters', 'balance-letters.index', p('finance.ledger.read'), letters.index],
    ['POST', '/balance-letters', 'balance-letters.store', p('finance.balance-letter.manage'), letters.store],
    ['GET', '/balance-letters/print', 'balance-letters.print', p('finance.ledger.read'), letters.print],
    ['GET', '/balance-letters/:id', 'balance-letters.show', p('finance.ledger.read'), letters.show],
    ['GET', '/balance-letters/:id/print', 'balance-letters.print-one', p('finance.ledger.read'), letters.printOne],
    ['POST', '/balance-letters/:id', 'balance-letters.answer', p('finance.balance-letter.manage'), letters.answer],
    ['GET', '/payment-runs', 'payment-runs.index', p('finance.payment.read'), paymentRuns.index],
    ['POST', '/payment-runs', 'payment-runs.store', p('finance.payment.create'), paymentRuns.store],
    ['GET', '/payment-runs/:id', 'payment-runs.show', p('finance.payment.read'), paymentRuns.show],
    ['POST', '/payment-runs/:id', 'payment-runs.update', p('finance.payment.create'), paymentRuns.update],
    ['POST', '/payment-runs/:id/delete', 'payment-runs.delete', p('finance.payment.create'), paymentRuns.remove],
    ['GET', '/payment-runs/:id/file', 'payment-runs.file', p('finance.payment.post'), paymentRuns.file],
    ['GET', '/reports/cash-flow', 'reports.cash-flow', p('finance.report.read'), reports.cashFlow],
    ['GET', '/reports/cash-flow/export', 'reports.cash-flow-export', p('finance.report.read'), reports.cashFlowExport],
    ['GET', '/reports/fx', 'reports.fx', p('finance.report.read'), fx.differences],
    ['GET', '/reports/fx/export', 'reports.fx-export', p('finance.report.read'), fx.differencesExport],
    ['POST', '/reports/fx/:id/invoice', 'reports.fx-invoice', p('finance.fx.manage'), fx.createInvoice],
    ['GET', '/fx-revaluations', 'fx-revaluations.index', p('finance.fx.manage'), fx.revaluations],
    ['POST', '/fx-revaluations', 'fx-revaluations.store', p('finance.fx.manage'), fx.postRevaluation],
    ['GET', '/fx-revaluations/:id', 'fx-revaluations.show', p('finance.fx.manage'), fx.revaluation],
    ['POST', '/fx-revaluations/:id/cancel', 'fx-revaluations.cancel', p('finance.fx.manage'), fx.cancelRevaluation],
    ['GET', '/bank-statements', 'bank-statements.index', reconcile, bank.index],
    ['POST', '/bank-statements', 'bank-statements.import', reconcile, bank.importFile],
    ['GET', '/bank-statements/:id', 'bank-statements.show', reconcile, bank.show],
    ['POST', '/bank-statements/:id/confirm', 'bank-statements.confirm', reconcile, bank.confirm],
    ['POST', '/bank-statements/:id/refresh', 'bank-statements.refresh', reconcile, bank.refresh],
    ['POST', '/bank-statements/:id/delete', 'bank-statements.delete', reconcile, bank.remove],
    ['GET', '/bank-lines/:id', 'bank-lines.candidates', reconcile, bank.line],
    ['POST', '/bank-lines/:id', 'bank-lines.match', reconcile, bank.match],
    ['POST', '/bank-lines/:id/undo', 'bank-lines.undo', reconcile, bank.undo],
    ['GET', '/bank-rules', 'bank-rules.index', reconcile, bank.rules],
    ['POST', '/bank-rules', 'bank-rules.store', reconcile, bank.saveRule],
    ['POST', '/bank-rules/:id', 'bank-rules.update', reconcile, bank.saveRule],
    ['POST', '/bank-rules/:id/delete', 'bank-rules.delete', reconcile, bank.deleteRule],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name], ...(UPLOADS.has(name) ? { uploads: true } : {}) })
}
