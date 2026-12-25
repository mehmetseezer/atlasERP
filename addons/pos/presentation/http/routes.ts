import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetStore } from '../../contracts/store.ts'
import * as store from './controllers/store.controller.ts'
import { GetCashier } from '../../contracts/cashier.ts'
import * as cashier from './controllers/cashier.controller.ts'
import { GetRegister } from '../../contracts/register.ts'
import * as register from './controllers/register.controller.ts'
import { GetGiftCard } from '../../contracts/gift-card.ts'
import * as giftCard from './controllers/gift-card.controller.ts'
import { GetShift, GetShiftTimeline } from '../../contracts/shift.ts'
import * as shift from './controllers/shift.controller.ts'
import * as shiftReports from './controllers/shift-reports.controller.ts'
import { GetReceipt, GetReceiptTimeline } from '../../contracts/receipt.ts'
import * as receipt from './controllers/receipt.controller.ts'
import * as receiptReports from './controllers/receipt-reports.controller.ts'
import * as reports from './controllers/reports.controller.ts'
import * as terminal from './controllers/terminal.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'stores.index': { mine: true },
  'cashiers.index': { mine: true },
  'registers.index': { mine: true },
  'gift-cards.index': { mine: true },
  'shifts.index': { mine: true },
  'receipts.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'stores.show': { type: 'pos.store', read: GetStore, edit: 'pos.store.update' },
  'cashiers.show': { type: 'pos.cashier', read: GetCashier, edit: 'pos.cashier.update' },
  'registers.show': { type: 'pos.register', read: GetRegister, edit: 'pos.register.update' },
  'gift-cards.show': { type: 'pos.gift-card', read: GetGiftCard, edit: 'pos.gift-card.update' },
  'shifts.show': { type: 'pos.shift', read: GetShift, edit: 'pos.shift.close', timeline: GetShiftTimeline },
  'receipts.show': { type: 'pos.receipt', read: GetReceipt, edit: 'pos.receipt.update', timeline: GetReceiptTimeline },
  // atlas:records
}

/** Perakende satış ekranları: /pos/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('pos.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('pos.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('pos.settings.manage'), settings.update],
    ['GET', '/stores', 'stores.index', p('pos.store.read'), store.index],
    ['GET', '/stores/new', 'stores.new', p('pos.store.create'), store.create],
    ['POST', '/stores', 'stores.store', p('pos.store.create'), store.store],
    ['GET', '/stores/:id', 'stores.show', p('pos.store.read'), store.show],
    ['POST', '/stores/:id', 'stores.update', p('pos.store.update'), store.update],
    ['GET', '/stores/:id/delete', 'stores.delete', p('pos.store.delete'), store.confirmDelete],
    ['POST', '/stores/:id/delete', 'stores.destroy', p('pos.store.delete'), store.destroy],
    ['GET', '/cashiers', 'cashiers.index', p('pos.cashier.read'), cashier.index],
    ['GET', '/cashiers/new', 'cashiers.new', p('pos.cashier.create'), cashier.create],
    ['POST', '/cashiers', 'cashiers.store', p('pos.cashier.create'), cashier.store],
    ['GET', '/cashiers/:id', 'cashiers.show', p('pos.cashier.read'), cashier.show],
    ['POST', '/cashiers/:id', 'cashiers.update', p('pos.cashier.update'), cashier.update],
    ['GET', '/cashiers/:id/delete', 'cashiers.delete', p('pos.cashier.delete'), cashier.confirmDelete],
    ['POST', '/cashiers/:id/delete', 'cashiers.destroy', p('pos.cashier.delete'), cashier.destroy],
    ['GET', '/registers', 'registers.index', p('pos.register.read'), register.index],
    ['GET', '/registers/new', 'registers.new', p('pos.register.create'), register.create],
    ['POST', '/registers', 'registers.store', p('pos.register.create'), register.store],
    ['GET', '/registers/:id', 'registers.show', p('pos.register.read'), register.show],
    ['POST', '/registers/:id', 'registers.update', p('pos.register.update'), register.update],
    ['GET', '/registers/:id/delete', 'registers.delete', p('pos.register.delete'), register.confirmDelete],
    ['POST', '/registers/:id/delete', 'registers.destroy', p('pos.register.delete'), register.destroy],
    ['GET', '/gift-cards', 'gift-cards.index', p('pos.gift-card.read'), giftCard.index],
    ['GET', '/gift-cards/:id', 'gift-cards.show', p('pos.gift-card.read'), giftCard.show],
    ['POST', '/gift-cards/:id', 'gift-cards.update', p('pos.gift-card.update'), giftCard.update],
    ['GET', '/shifts', 'shifts.index', p('pos.shift.read'), shift.index],
    ['GET', '/shifts/export', 'shifts.export', p('pos.shift.export'), shiftReports.exportAll],
    ['GET', '/shifts/:id', 'shifts.show', p('pos.shift.read'), shift.show],
    ['GET', '/receipts', 'receipts.index', p('pos.receipt.read'), receipt.index],
    ['GET', '/receipts/export', 'receipts.export', p('pos.receipt.export'), receiptReports.exportAll],
    ['GET', '/receipts/:id', 'receipts.show', p('pos.receipt.read'), receipt.show],
    ['POST', '/receipts/:id', 'receipts.update', p('pos.receipt.update'), receipt.update],
    ['POST', '/cashiers/:id/pin', 'cashiers.pin', p('pos.cashier.set-pin'), cashier.setPin],
    ['POST', '/shifts/:id/z-report', 'shifts.z-report', p('pos.shift.close'), shift.setZReport],
    ['POST', '/shifts/:id/retry', 'shifts.retry', p('pos.shift.close'), shift.retry],
    ['POST', '/receipts/:id/void', 'receipts.void', p('pos.terminal.void'), receipt.voidIt],
    ['GET', '/receipts/:id/print', 'receipts.print', p('pos.receipt.read'), receipt.print],
    ['GET', '/reports', 'reports.index', p('pos.report.read'), reports.index],
    ['GET', '/reports/export', 'reports.export', p('pos.report.read'), reports.exportCsv],
    ['GET', '/terminal', 'terminal.index', p('pos.terminal.sell'), terminal.index],
    ['GET', '/terminal/:registerId', 'terminal.show', p('pos.terminal.sell'), terminal.show],
    ['GET', '/terminal/:registerId/state', 'terminal.state', p('pos.terminal.sell'), terminal.state],
    ['GET', '/terminal/:registerId/catalog', 'terminal.catalog', p('pos.terminal.sell'), terminal.catalog],
    ['GET', '/terminal/:registerId/partners', 'terminal.partners', p('pos.terminal.sell'), terminal.partners],
    ['GET', '/terminal/:registerId/gift-card', 'terminal.gift-card', p('pos.terminal.sell'), terminal.giftCard],
    ['GET', '/terminal/:registerId/returnable', 'terminal.returnable', p('pos.terminal.return'), terminal.returnable],
    ['GET', '/terminal/:registerId/shift', 'terminal.shift', p('pos.shift.read'), terminal.shiftSummary],
    ['POST', '/terminal/:registerId/prices', 'terminal.prices', p('pos.terminal.sell'), terminal.prices],
    ['POST', '/terminal/:registerId/checkout', 'terminal.checkout', p('pos.terminal.sell'), terminal.checkoutSale],
    ['POST', '/terminal/:registerId/sync', 'terminal.sync', p('pos.terminal.sell'), terminal.sync],
    ['POST', '/terminal/:registerId/park', 'terminal.park', p('pos.terminal.sell'), terminal.park],
    ['POST', '/terminal/:registerId/discard', 'terminal.discard', p('pos.terminal.sell'), terminal.discard],
    ['POST', '/terminal/:registerId/gift-cards', 'terminal.sell-gift-card', p('pos.terminal.sell'), terminal.sellGiftCard],
    ['POST', '/terminal/:registerId/returns', 'terminal.returns', p('pos.terminal.return'), terminal.registerReturn],
    ['POST', '/terminal/:registerId/approve', 'terminal.approve', p('pos.terminal.sell'), terminal.approve],
    ['POST', '/terminal/:registerId/open', 'terminal.open', p('pos.shift.open'), terminal.openShift],
    ['POST', '/terminal/:registerId/cash', 'terminal.cash', p('pos.shift.close'), terminal.cashMove],
    ['POST', '/terminal/:registerId/close', 'terminal.close', p('pos.shift.close'), terminal.close],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
