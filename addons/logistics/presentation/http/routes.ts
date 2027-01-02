import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import { GetCarrier, GetCarrierTimeline } from '../../contracts/carrier.ts'
import * as carrier from './controllers/carrier.controller.ts'
import * as carrierReports from './controllers/carrier-reports.controller.ts'
import { GetCarrierVehicle } from '../../contracts/carrier-vehicle.ts'
import * as carrierVehicle from './controllers/carrier-vehicle.controller.ts'
import * as carrierVehicleReports from './controllers/carrier-vehicle-reports.controller.ts'
import { GetCarrierDriver } from '../../contracts/carrier-driver.ts'
import * as carrierDriver from './controllers/carrier-driver.controller.ts'
import { GetTrip, GetTripTimeline } from '../../contracts/trip.ts'
import * as trip from './controllers/trip.controller.ts'
import * as tripReports from './controllers/trip-reports.controller.ts'
import * as tripCalendar from './controllers/trip-calendar.controller.ts'
import { GetOrder, GetOrderTimeline } from '../../contracts/order.ts'
import * as order from './controllers/order.controller.ts'
import * as orderReports from './controllers/order-reports.controller.ts'
import * as orderBoard from './controllers/order-board.controller.ts'
import * as orderCalendar from './controllers/order-calendar.controller.ts'
import { GetOffer } from '../../contracts/offer.ts'
import * as offer from './controllers/offer.controller.ts'
import { GetDocument, GetDocumentTimeline } from '../../contracts/document.ts'
import * as document from './controllers/document.controller.ts'
import * as documentReports from './controllers/document-reports.controller.ts'
import * as documentCalendar from './controllers/document-calendar.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as driverPage from './controllers/driver-page.controller.ts'
import * as orderInvoicing from './controllers/order-invoicing.controller.ts'
import * as orderSplit from './controllers/order-split.controller.ts'
import * as orderPlan from './controllers/order-plan.controller.ts'
import { GetRate } from '../../contracts/rate.ts'
import * as rate from './controllers/rate.controller.ts'
import { GetSchedule } from '../../contracts/schedule.ts'
import * as schedule from './controllers/schedule.controller.ts'
import { GetClaim, GetClaimTimeline } from '../../contracts/claim.ts'
import * as claim from './controllers/claim.controller.ts'
import * as claimReports from './controllers/claim-reports.controller.ts'
import * as fieldWork from './controllers/field-work.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'carriers.index': { mine: true },
  'carrier-vehicles.index': { mine: true },
  'carrier-drivers.index': { mine: true },
  'trips.index': { mine: true, open: true },
  'orders.index': { mine: true, open: true },
  'offers.index': { mine: true, open: true },
  'documents.index': { mine: true, open: true },
  'rates.index': { mine: true },
  'schedules.index': { mine: true },
  'claims.index': { mine: true, open: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'carriers.show': { type: 'logistics.carrier', read: GetCarrier, edit: 'logistics.carrier.update', timeline: GetCarrierTimeline },
  'carrier-vehicles.show': { type: 'logistics.carrier-vehicle', read: GetCarrierVehicle, edit: 'logistics.carrier-vehicle.update' },
  'carrier-drivers.show': { type: 'logistics.carrier-driver', read: GetCarrierDriver, edit: 'logistics.carrier-driver.update' },
  'trips.show': { type: 'logistics.trip', read: GetTrip, edit: 'logistics.trip.update', timeline: GetTripTimeline },
  'orders.show': { type: 'logistics.order', read: GetOrder, edit: 'logistics.order.update', timeline: GetOrderTimeline },
  'offers.show': { type: 'logistics.offer', read: GetOffer, edit: 'logistics.offer.update' },
  'documents.show': { type: 'logistics.document', read: GetDocument, edit: 'logistics.document.update', timeline: GetDocumentTimeline },
  'rates.show': { type: 'logistics.rate', read: GetRate, edit: 'logistics.rate.update' },
  'schedules.show': { type: 'logistics.schedule', read: GetSchedule, edit: 'logistics.schedule.update' },
  'claims.show': { type: 'logistics.claim', read: GetClaim, edit: 'logistics.claim.update', timeline: GetClaimTimeline },
  // atlas:records
}

/** Nakliye ekranları: /logistics/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('logistics.workspace.read'), workspace.index],
    ['GET', '/carriers', 'carriers.index', p('logistics.carrier.read'), carrier.index],
    ['GET', '/carriers/new', 'carriers.new', p('logistics.carrier.create'), carrier.create],
    ['GET', '/carriers/scorecard', 'carriers.scorecard', p('logistics.carrier.read'), fieldWork.scorecard],
    ['GET', '/carriers/export', 'carriers.export', p('logistics.carrier.export'), carrierReports.exportAll],
    ['POST', '/carriers', 'carriers.store', p('logistics.carrier.create'), carrier.store],
    ['GET', '/carriers/:id', 'carriers.show', p('logistics.carrier.read'), carrier.show],
    ['POST', '/carriers/:id', 'carriers.update', p('logistics.carrier.update'), carrier.update],
    ['GET', '/carriers/:id/delete', 'carriers.delete', p('logistics.carrier.delete'), carrier.confirmDelete],
    ['POST', '/carriers/:id/delete', 'carriers.destroy', p('logistics.carrier.delete'), carrier.destroy],
    ['GET', '/carrier-vehicles', 'carrier-vehicles.index', p('logistics.carrier-vehicle.read'), carrierVehicle.index],
    ['GET', '/carrier-vehicles/new', 'carrier-vehicles.new', p('logistics.carrier-vehicle.create'), carrierVehicle.create],
    ['GET', '/carrier-vehicles/export', 'carrier-vehicles.export', p('logistics.carrier-vehicle.export'), carrierVehicleReports.exportAll],
    ['POST', '/carrier-vehicles', 'carrier-vehicles.store', p('logistics.carrier-vehicle.create'), carrierVehicle.store],
    ['GET', '/carrier-vehicles/:id', 'carrier-vehicles.show', p('logistics.carrier-vehicle.read'), carrierVehicle.show],
    ['POST', '/carrier-vehicles/:id', 'carrier-vehicles.update', p('logistics.carrier-vehicle.update'), carrierVehicle.update],
    ['GET', '/carrier-vehicles/:id/delete', 'carrier-vehicles.delete', p('logistics.carrier-vehicle.delete'), carrierVehicle.confirmDelete],
    ['POST', '/carrier-vehicles/:id/delete', 'carrier-vehicles.destroy', p('logistics.carrier-vehicle.delete'), carrierVehicle.destroy],
    ['GET', '/carrier-drivers', 'carrier-drivers.index', p('logistics.carrier-driver.read'), carrierDriver.index],
    ['GET', '/carrier-drivers/new', 'carrier-drivers.new', p('logistics.carrier-driver.create'), carrierDriver.create],
    ['POST', '/carrier-drivers', 'carrier-drivers.store', p('logistics.carrier-driver.create'), carrierDriver.store],
    ['GET', '/carrier-drivers/:id', 'carrier-drivers.show', p('logistics.carrier-driver.read'), carrierDriver.show],
    ['POST', '/carrier-drivers/:id', 'carrier-drivers.update', p('logistics.carrier-driver.update'), carrierDriver.update],
    ['GET', '/carrier-drivers/:id/delete', 'carrier-drivers.delete', p('logistics.carrier-driver.delete'), carrierDriver.confirmDelete],
    ['POST', '/carrier-drivers/:id/delete', 'carrier-drivers.destroy', p('logistics.carrier-driver.delete'), carrierDriver.destroy],
    ['POST', '/carrier-drivers/:id/reveal', 'carrier-drivers.reveal', p('logistics.carrier-driver.reveal'), carrierDriver.reveal],
    ['GET', '/trips', 'trips.index', p('logistics.trip.read'), trip.index],
    ['GET', '/trips/new', 'trips.new', p('logistics.trip.create'), trip.create],
    ['GET', '/trips/export', 'trips.export', p('logistics.trip.export'), tripReports.exportAll],
    ['GET', '/trips/reports/profit', 'trips.report-profit', p('logistics.trip.report'), tripReports.report('profit')],
    ['GET', '/trips/reports/profit/export', 'trips.report-profit-export', p('logistics.trip.export'), tripReports.exportReport('profit')],
    ['GET', '/trips/calendar', 'trips.calendar', p('logistics.trip.read'), tripCalendar.calendar],
    ['POST', '/trips', 'trips.store', p('logistics.trip.create'), trip.store],
    ['GET', '/trips/:id', 'trips.show', p('logistics.trip.read'), trip.show],
    ['POST', '/trips/:id', 'trips.update', p('logistics.trip.update'), trip.update],
    ['GET', '/trips/:id/delete', 'trips.delete', p('logistics.trip.delete'), trip.confirmDelete],
    ['POST', '/trips/:id/delete', 'trips.destroy', p('logistics.trip.delete'), trip.destroy],
    ['POST', '/trips/:id/depart', 'trips.depart', p('logistics.trip.depart'), trip.act('depart')],
    ['POST', '/trips/:id/complete', 'trips.complete', p('logistics.trip.complete'), trip.act('complete')],
    ['POST', '/trips/:id/bill', 'trips.bill', p('logistics.trip.bill'), trip.bill],
    ['POST', '/trips/:id/advance', 'trips.advance', p('logistics.trip.advance'), trip.giveAdvance],
    ['POST', '/trips/:id/withdraw-advance', 'trips.withdraw-advance', p('logistics.trip.advance'), trip.withdrawAdvance],
    ['POST', '/trips/:id/link-bill', 'trips.link-bill', p('logistics.trip.bill'), trip.linkBill],
    ['POST', '/trips/:id/unlink-bill', 'trips.unlink-bill', p('logistics.trip.bill'), trip.unlinkBill],
    ['GET', '/trips/:id/instruction', 'trips.instruction', p('logistics.trip.read'), fieldWork.instruction],
    ['POST', '/trips/:id/uetds', 'trips.uetds', p('logistics.trip.update'), fieldWork.uetds],
    ['POST', '/trips/:id/renew-link', 'trips.renew-link', p('logistics.trip.update'), trip.renewLink],
    ['POST', '/trips/:id/cancel', 'trips.cancel', p('logistics.trip.cancel'), trip.act('cancel')],
    ['GET', '/orders', 'orders.index', p('logistics.order.read'), order.index],
    ['GET', '/orders/new', 'orders.new', p('logistics.order.create'), order.create],
    ['GET', '/orders/export', 'orders.export', p('logistics.order.export'), orderReports.exportAll],
    ['GET', '/orders/reports/customers', 'orders.report-customers', p('logistics.order.report'), orderReports.report('customers')],
    ['GET', '/orders/reports/customers/export', 'orders.report-customers-export', p('logistics.order.export'), orderReports.exportReport('customers')],
    ['GET', '/orders/board', 'orders.board', p('logistics.order.read'), orderBoard.board],
    ['GET', '/orders/calendar', 'orders.calendar', p('logistics.order.read'), orderCalendar.calendar],
    ['GET', '/orders/invoicing', 'orders.invoicing', p('logistics.order.invoice'), orderInvoicing.show],
    ['POST', '/orders/invoicing', 'orders.invoicing-save', p('logistics.order.invoice'), orderInvoicing.submit],
    ['POST', '/orders', 'orders.store', p('logistics.order.create'), order.store],
    ['GET', '/orders/:id', 'orders.show', p('logistics.order.read'), order.show],
    ['POST', '/orders/:id', 'orders.update', p('logistics.order.update'), order.update],
    ['GET', '/orders/:id/delete', 'orders.delete', p('logistics.order.delete'), order.confirmDelete],
    ['POST', '/orders/:id/delete', 'orders.destroy', p('logistics.order.delete'), order.destroy],
    ['GET', '/orders/:id/assign', 'orders.assign', p('logistics.order.plan'), orderPlan.show],
    ['POST', '/orders/:id/plan', 'orders.plan', p('logistics.order.plan'), orderPlan.submit],
    ['GET', '/orders/:id/split', 'orders.split', p('logistics.order.plan'), orderSplit.show],
    ['POST', '/orders/:id/split', 'orders.split-save', p('logistics.order.plan'), orderSplit.submit],
    ['POST', '/orders/:id/charges', 'orders.charges', p('logistics.order.update'), order.saveCharges],
    ['POST', '/orders/:id/storage', 'orders.storage', p('logistics.order.update'), order.chargeStorage],
    ['POST', '/orders/:id/merge', 'orders.merge', p('logistics.order.plan'), order.merge],
    ['POST', '/orders/:id/deliver-stop', 'orders.deliver-stop', p('logistics.order.deliver'), order.deliverStop],
    ['POST', '/orders/:id/pod', 'orders.pod', p('logistics.order.deliver'), order.receivePod],
    ['POST', '/orders/:id/release', 'orders.release', p('logistics.order.release'), order.act('release')],
    ['POST', '/orders/:id/load', 'orders.load', p('logistics.order.load'), order.act('load')],
    ['POST', '/orders/:id/deliver', 'orders.deliver', p('logistics.order.deliver'), order.act('deliver')],
    ['POST', '/orders/:id/invoice', 'orders.invoice', p('logistics.order.invoice'), order.act('invoice')],
    ['POST', '/orders/:id/uninvoice', 'orders.uninvoice', p('logistics.order.uninvoice'), order.act('uninvoice')],
    ['POST', '/orders/:id/cancel', 'orders.cancel', p('logistics.order.cancel'), order.act('cancel')],
    ['POST', '/orders/:id/move', 'orders.move', p('logistics.order.read'), orderBoard.move],
    ['GET', '/offers', 'offers.index', p('logistics.offer.read'), offer.index],
    ['GET', '/offers/new', 'offers.new', p('logistics.offer.create'), offer.create],
    ['POST', '/offers', 'offers.store', p('logistics.offer.create'), offer.store],
    ['GET', '/offers/:id', 'offers.show', p('logistics.offer.read'), offer.show],
    ['POST', '/offers/:id', 'offers.update', p('logistics.offer.update'), offer.update],
    ['GET', '/offers/:id/delete', 'offers.delete', p('logistics.offer.delete'), offer.confirmDelete],
    ['POST', '/offers/:id/delete', 'offers.destroy', p('logistics.offer.delete'), offer.destroy],
    ['POST', '/offers/:id/accept', 'offers.accept', p('logistics.offer.accept'), offer.act('accept')],
    ['POST', '/offers/:id/reject', 'offers.reject', p('logistics.offer.reject'), offer.act('reject')],
    ['GET', '/documents', 'documents.index', p('logistics.document.read'), document.index],
    ['GET', '/documents/new', 'documents.new', p('logistics.document.create'), document.create],
    ['GET', '/documents/export', 'documents.export', p('logistics.document.export'), documentReports.exportAll],
    ['GET', '/documents/calendar', 'documents.calendar', p('logistics.document.read'), documentCalendar.calendar],
    ['POST', '/documents', 'documents.store', p('logistics.document.create'), document.store],
    ['GET', '/documents/:id', 'documents.show', p('logistics.document.read'), document.show],
    ['POST', '/documents/:id', 'documents.update', p('logistics.document.update'), document.update],
    ['GET', '/documents/:id/delete', 'documents.delete', p('logistics.document.delete'), document.confirmDelete],
    ['POST', '/documents/:id/delete', 'documents.destroy', p('logistics.document.delete'), document.destroy],
    ['POST', '/documents/:id/replace', 'documents.replace', p('logistics.document.replace'), document.act('replace')],
    ['GET', '/settings', 'settings.show', p('logistics.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('logistics.settings.manage'), settings.update],
    ['GET', '/orders/:id/delivery-note', 'orders.delivery-note', p('logistics.order.read'), fieldWork.deliveryNote],
    ['POST', '/orders/:id/track', 'orders.track', p('logistics.order.update'), fieldWork.setTracking(true)],
    ['POST', '/orders/:id/untrack', 'orders.untrack', p('logistics.order.update'), fieldWork.setTracking(false)],
    ['GET', '/track/:token', 'tracking.show', { publicLink: 'logistics.order' }, fieldWork.track],
    ['GET', '/driver/:token', 'driver.show', { publicLink: 'logistics.trip' }, driverPage.show],
    ['POST', '/driver/:token', 'driver.report', { publicLink: 'logistics.trip' }, driverPage.report],
    ['GET', '/rates', 'rates.index', p('logistics.rate.read'), rate.index],
    ['GET', '/rates/new', 'rates.new', p('logistics.rate.create'), rate.create],
    ['POST', '/rates', 'rates.store', p('logistics.rate.create'), rate.store],
    ['GET', '/rates/:id', 'rates.show', p('logistics.rate.read'), rate.show],
    ['POST', '/rates/:id', 'rates.update', p('logistics.rate.update'), rate.update],
    ['GET', '/rates/:id/delete', 'rates.delete', p('logistics.rate.delete'), rate.confirmDelete],
    ['POST', '/rates/:id/delete', 'rates.destroy', p('logistics.rate.delete'), rate.destroy],
    ['GET', '/schedules', 'schedules.index', p('logistics.schedule.read'), schedule.index],
    ['GET', '/schedules/new', 'schedules.new', p('logistics.schedule.create'), schedule.create],
    ['POST', '/schedules', 'schedules.store', p('logistics.schedule.create'), schedule.store],
    ['GET', '/schedules/:id', 'schedules.show', p('logistics.schedule.read'), schedule.show],
    ['POST', '/schedules/:id', 'schedules.update', p('logistics.schedule.update'), schedule.update],
    ['GET', '/schedules/:id/delete', 'schedules.delete', p('logistics.schedule.delete'), schedule.confirmDelete],
    ['POST', '/schedules/:id/delete', 'schedules.destroy', p('logistics.schedule.delete'), schedule.destroy],
    ['GET', '/claims', 'claims.index', p('logistics.claim.read'), claim.index],
    ['GET', '/claims/new', 'claims.new', p('logistics.claim.create'), claim.create],
    ['GET', '/claims/export', 'claims.export', p('logistics.claim.export'), claimReports.exportAll],
    ['GET', '/claims/reports/losses', 'claims.report-losses', p('logistics.claim.report'), claimReports.report('losses')],
    ['GET', '/claims/reports/losses/export', 'claims.report-losses-export', p('logistics.claim.export'), claimReports.exportReport('losses')],
    ['POST', '/claims', 'claims.store', p('logistics.claim.create'), claim.store],
    ['GET', '/claims/:id', 'claims.show', p('logistics.claim.read'), claim.show],
    ['POST', '/claims/:id', 'claims.update', p('logistics.claim.update'), claim.update],
    ['GET', '/claims/:id/delete', 'claims.delete', p('logistics.claim.delete'), claim.confirmDelete],
    ['POST', '/claims/:id/delete', 'claims.destroy', p('logistics.claim.delete'), claim.destroy],
    ['POST', '/claims/:id/recharge', 'claims.recharge', p('logistics.claim.recharge'), fieldWork.recharge],
    ['POST', '/claims/:id/accept', 'claims.accept', p('logistics.claim.accept'), claim.act('accept')],
    ['POST', '/claims/:id/settle', 'claims.settle', p('logistics.claim.settle'), claim.act('settle')],
    ['POST', '/claims/:id/reject', 'claims.reject', p('logistics.claim.reject'), claim.act('reject')],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
