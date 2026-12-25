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
  'shifts.show': { type: 'pos.shift', read: GetShift, edit: 'pos.shift.update', timeline: GetShiftTimeline },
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
    ['GET', '/gift-cards/new', 'gift-cards.new', p('pos.gift-card.create'), giftCard.create],
    ['POST', '/gift-cards', 'gift-cards.store', p('pos.gift-card.create'), giftCard.store],
    ['GET', '/gift-cards/:id', 'gift-cards.show', p('pos.gift-card.read'), giftCard.show],
    ['POST', '/gift-cards/:id', 'gift-cards.update', p('pos.gift-card.update'), giftCard.update],
    ['GET', '/gift-cards/:id/delete', 'gift-cards.delete', p('pos.gift-card.delete'), giftCard.confirmDelete],
    ['POST', '/gift-cards/:id/delete', 'gift-cards.destroy', p('pos.gift-card.delete'), giftCard.destroy],
    ['GET', '/shifts', 'shifts.index', p('pos.shift.read'), shift.index],
    ['GET', '/shifts/new', 'shifts.new', p('pos.shift.create'), shift.create],
    ['GET', '/shifts/export', 'shifts.export', p('pos.shift.export'), shiftReports.exportAll],
    ['POST', '/shifts', 'shifts.store', p('pos.shift.create'), shift.store],
    ['GET', '/shifts/:id', 'shifts.show', p('pos.shift.read'), shift.show],
    ['POST', '/shifts/:id', 'shifts.update', p('pos.shift.update'), shift.update],
    ['GET', '/shifts/:id/delete', 'shifts.delete', p('pos.shift.delete'), shift.confirmDelete],
    ['POST', '/shifts/:id/delete', 'shifts.destroy', p('pos.shift.delete'), shift.destroy],
    ['GET', '/receipts', 'receipts.index', p('pos.receipt.read'), receipt.index],
    ['GET', '/receipts/new', 'receipts.new', p('pos.receipt.create'), receipt.create],
    ['GET', '/receipts/export', 'receipts.export', p('pos.receipt.export'), receiptReports.exportAll],
    ['POST', '/receipts', 'receipts.store', p('pos.receipt.create'), receipt.store],
    ['GET', '/receipts/:id', 'receipts.show', p('pos.receipt.read'), receipt.show],
    ['POST', '/receipts/:id', 'receipts.update', p('pos.receipt.update'), receipt.update],
    ['GET', '/receipts/:id/delete', 'receipts.delete', p('pos.receipt.delete'), receipt.confirmDelete],
    ['POST', '/receipts/:id/delete', 'receipts.destroy', p('pos.receipt.delete'), receipt.destroy],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
