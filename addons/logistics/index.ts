/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { logisticsTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { carrierCommandHandlers, carrierQueryHandlers } from './application/carrier.ts'
import { carrierRefs } from './infrastructure/adapters/carrier-refs.ts'
import { carrierLinkQueryHandlers } from './application/carrier-links.ts'
import { carrierLinks } from './infrastructure/adapters/carrier-links.ts'
import { carrierPanelQueryHandlers } from './application/carrier-panels.ts'
import { registerCarrierPanels } from './infrastructure/adapters/carrier-panels.ts'
import { carrierReportQueryHandlers } from './application/carrier-reports.ts'
import { CarrierPanel } from './contracts/carrier.ts'
import { carrierExtraQueryHandlers } from './application/carrier-extras.ts'
import { carrierVehicleCommandHandlers, carrierVehicleQueryHandlers } from './application/carrier-vehicle.ts'
import { carrierVehicleRefs } from './infrastructure/adapters/carrier-vehicle-refs.ts'
import { carrierVehiclePanelQueryHandlers } from './application/carrier-vehicle-panels.ts'
import { registerCarrierVehiclePanels } from './infrastructure/adapters/carrier-vehicle-panels.ts'
import { carrierVehicleReportQueryHandlers } from './application/carrier-vehicle-reports.ts'
import { CarrierVehiclePanel } from './contracts/carrier-vehicle.ts'
import { carrierDriverCommandHandlers, carrierDriverQueryHandlers } from './application/carrier-driver.ts'
import { carrierDriverRefs } from './infrastructure/adapters/carrier-driver-refs.ts'
import { carrierDriverPanelQueryHandlers } from './application/carrier-driver-panels.ts'
import { registerCarrierDriverPanels } from './infrastructure/adapters/carrier-driver-panels.ts'
import { CarrierDriverPanel } from './contracts/carrier-driver.ts'
import { TripSequence, tripCommandHandlers, tripQueryHandlers } from './application/trip.ts'
import { tripRefs } from './infrastructure/adapters/trip-refs.ts'
import { tripLinkQueryHandlers } from './application/trip-links.ts'
import { tripLinks } from './infrastructure/adapters/trip-links.ts'
import { tripPanelQueryHandlers } from './application/trip-panels.ts'
import { registerTripPanels } from './infrastructure/adapters/trip-panels.ts'
import { tripReportQueryHandlers } from './application/trip-reports.ts'
import { TripPanel } from './contracts/trip.ts'
import { tripExtraQueryHandlers } from './application/trip-extras.ts'
import { OrderSequence, orderCommandHandlers, orderQueryHandlers } from './application/order.ts'
import { orderRefs } from './infrastructure/adapters/order-refs.ts'
import { orderLinkQueryHandlers } from './application/order-links.ts'
import { orderLinks } from './infrastructure/adapters/order-links.ts'
import { orderPanelQueryHandlers } from './application/order-panels.ts'
import { registerOrderPanels } from './infrastructure/adapters/order-panels.ts'
import { orderReportQueryHandlers } from './application/order-reports.ts'
import { OrderPanel } from './contracts/order.ts'
import { orderExtraQueryHandlers } from './application/order-extras.ts'
import { OfferSequence, offerCommandHandlers, offerQueryHandlers } from './application/offer.ts'
import { offerRefs } from './infrastructure/adapters/offer-refs.ts'
import { offerPanelQueryHandlers } from './application/offer-panels.ts'
import { registerOfferPanels } from './infrastructure/adapters/offer-panels.ts'
import { DocumentSequence, documentCommandHandlers, documentQueryHandlers } from './application/document.ts'
import { documentRefs } from './infrastructure/adapters/document-refs.ts'
import { documentLinkQueryHandlers } from './application/document-links.ts'
import { documentLinks } from './infrastructure/adapters/document-links.ts'
import { documentPanelQueryHandlers } from './application/document-panels.ts'
import { registerDocumentPanels } from './infrastructure/adapters/document-panels.ts'
import { documentReportQueryHandlers } from './application/document-reports.ts'
import { documentReminderCommandHandlers, documentReminders } from './application/document-reminders.ts'
import { documentExtraQueryHandlers } from './application/document-extras.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { billingCommandHandlers } from './application/billing.ts'
import { checkQueryHandlers } from './application/checks.ts'
import { describeDocument } from './application/document-owner.ts'
import { driverLinkCommandHandlers, driverLinkQueryHandlers } from './application/driver-link.ts'
import { tripBillCommandHandlers, tripBillQueryHandlers } from './application/trip-bills.ts'
import { registerInvoiceWorkPanel } from './infrastructure/adapters/invoice-events.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { routeQueryHandlers } from './application/route.ts'
import { overviewQueryHandlers } from './application/overview.ts'
import { planningCommandHandlers, planningQueryHandlers } from './application/planning.ts'
import { carrierVehicleRules, documentRules, offerRules, orderRules } from './application/record-rules.ts'
import { tripRules } from './application/trip-rules.ts'
import { legCommandHandlers, legQueryHandlers } from './application/legs.ts'
import { chargeCommandHandlers } from './application/charges.ts'
import { orderInvoicingCommandHandlers, orderInvoicingQueryHandlers } from './application/order-invoicing.ts'
import { tripAdvanceCommandHandlers, tripAdvanceQueryHandlers } from './application/trip-advances.ts'
import { advanceService } from './infrastructure/adapters/advances.ts'
import { depotQueryHandlers } from './application/depot.ts'
import { depotService } from './infrastructure/adapters/depot.ts'
import { logisticsServices, type Buses } from './infrastructure/adapters/services.ts'
import { rateCommandHandlers, rateQueryHandlers } from './application/rate.ts'
import { rateRefs } from './infrastructure/adapters/rate-refs.ts'
import { rateLinkQueryHandlers } from './application/rate-links.ts'
import { rateLinks } from './infrastructure/adapters/rate-links.ts'
import { scheduleCommandHandlers, scheduleQueryHandlers } from './application/schedule.ts'
import { scheduleRefs } from './infrastructure/adapters/schedule-refs.ts'
import { recurringCommandHandlers, recurringQueryHandlers, scheduledOrders } from './application/recurring.ts'
import { ClaimSequence, claimCommandHandlers, claimQueryHandlers } from './application/claim.ts'
import { claimRefs } from './infrastructure/adapters/claim-refs.ts'
import { claimLinkQueryHandlers } from './application/claim-links.ts'
import { claimLinks } from './infrastructure/adapters/claim-links.ts'
import { claimPanelQueryHandlers } from './application/claim-panels.ts'
import { registerClaimPanels } from './infrastructure/adapters/claim-panels.ts'
import { claimReportQueryHandlers } from './application/claim-reports.ts'
import { claimExtraQueryHandlers } from './application/claim-extras.ts'
import { claimLossQueryHandlers, claimRechargeCommandHandlers } from './application/claim-recharge.ts'
import { hazardCommandHandlers } from './application/hazard.ts'
import { printQueryHandlers } from './application/print.ts'
import { scorecardQueryHandlers } from './application/scorecard.ts'
import { trackingCommandHandlers, trackingQueryHandlers } from './application/tracking.ts'
// atlas:imports

let buses: Buses | undefined
let stockReady = () => false

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const ready = () => {
      if (!buses) throw new Error('logistics modülü henüz hazır değil')
      return buses
    }
    const bus = () => ready().queries
    const t = logisticsTables(ctx.data)
    const deps = { t, s: logisticsServices(ready), depot: depotService(ready, () => stockReady()), advances: advanceService(ready), tripRefs: tripRefs(t, bus) }
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      ...carrierCommandHandlers(t.carriers, carrierRefs(bus)),
      ...carrierVehicleCommandHandlers(t.carrierVehicles, carrierVehicleRefs(t), carrierVehicleRules(deps)),
      ...carrierDriverCommandHandlers(t.carrierDrivers, carrierDriverRefs(t)),
      ...tripCommandHandlers(t.trips, t.tripLines, deps.tripRefs, tripRules(deps)),
      ...orderCommandHandlers(t.orders, orderRefs(bus), orderRules(deps)),
      ...offerCommandHandlers(t.offers, offerRefs(t), offerRules(deps)),
      ...documentCommandHandlers(t.documents, documentRefs(t, bus), documentRules(deps)),
      ...documentReminderCommandHandlers(t.documents, (row) => describeDocument(deps, row)),
      updateSettings(t.settings),
      ...planningCommandHandlers(deps),
      ...billingCommandHandlers(deps),
      ...driverLinkCommandHandlers(deps, () => ready().commands, bus),
      ...tripBillCommandHandlers(deps, bus),
      ...legCommandHandlers(deps),
      ...chargeCommandHandlers(deps),
      ...orderInvoicingCommandHandlers(deps),
      ...tripAdvanceCommandHandlers(deps),
      ...rateCommandHandlers(t.rates, rateRefs(bus)),
      ...scheduleCommandHandlers(t.schedules, scheduleRefs(t)),
      ...recurringCommandHandlers(deps, () => ready().commands),
      ...claimCommandHandlers(t.claims, claimRefs(t, bus)),
      ...claimRechargeCommandHandlers(deps),
      ...hazardCommandHandlers(deps, bus),
      ...trackingCommandHandlers(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...carrierQueryHandlers(t.carriers),
      ...carrierLinkQueryHandlers(carrierLinks(bus)),
      ...carrierPanelQueryHandlers(t.carriers),
      ...carrierReportQueryHandlers(t.carriers),
      ...carrierExtraQueryHandlers(t.carriers),
      ...carrierVehicleQueryHandlers(t.carrierVehicles),
      ...carrierVehiclePanelQueryHandlers(t.carrierVehicles),
      ...carrierVehicleReportQueryHandlers(t.carrierVehicles),
      ...carrierDriverQueryHandlers(t.carrierDrivers),
      ...carrierDriverPanelQueryHandlers(t.carrierDrivers),
      ...tripQueryHandlers(t.trips, t.tripLines),
      ...tripLinkQueryHandlers(tripLinks(bus)),
      ...tripPanelQueryHandlers(t.trips, t.tripLines),
      ...tripReportQueryHandlers(t.trips, t.tripLines),
      ...tripExtraQueryHandlers(t.trips),
      ...orderQueryHandlers(t.orders),
      ...orderLinkQueryHandlers(orderLinks(bus)),
      ...orderPanelQueryHandlers(t.orders),
      ...orderReportQueryHandlers(t.orders),
      ...orderExtraQueryHandlers(t.orders),
      ...offerQueryHandlers(t.offers),
      ...offerPanelQueryHandlers(t.offers),
      ...documentQueryHandlers(t.documents),
      ...documentLinkQueryHandlers(documentLinks(bus)),
      ...documentPanelQueryHandlers(t.documents),
      ...documentReportQueryHandlers(t.documents),
      ...documentExtraQueryHandlers(t.documents),
      getSettings(t.settings),
      ...planningQueryHandlers(deps),
      ...checkQueryHandlers(deps),
      ...driverLinkQueryHandlers(deps),
      ...routeQueryHandlers(deps),
      ...overviewQueryHandlers(deps),
      ...depotQueryHandlers(deps),
      ...tripBillQueryHandlers(deps),
      ...legQueryHandlers(deps),
      ...orderInvoicingQueryHandlers(deps),
      ...tripAdvanceQueryHandlers(deps),
      ...rateQueryHandlers(t.rates),
      ...rateLinkQueryHandlers(rateLinks(bus)),
      ...scheduleQueryHandlers(t.schedules),
      ...recurringQueryHandlers(deps),
      ...claimQueryHandlers(t.claims),
      ...claimLinkQueryHandlers(claimLinks(bus)),
      ...claimPanelQueryHandlers(t.claims),
      ...claimReportQueryHandlers(t.claims),
      ...claimExtraQueryHandlers(t.claims),
      ...claimLossQueryHandlers(deps),
      ...printQueryHandlers(deps),
      ...scorecardQueryHandlers(deps),
      ...trackingQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(CarrierPanel)
    registerCarrierPanels(ctx.extensions)
    ctx.extensions.declare(CarrierVehiclePanel)
    registerCarrierVehiclePanels(ctx.extensions)
    ctx.extensions.declare(CarrierDriverPanel)
    registerCarrierDriverPanels(ctx.extensions)
    ctx.sequences.define(TripSequence)
    ctx.extensions.declare(TripPanel)
    registerTripPanels(ctx.extensions)
    ctx.sequences.define(OrderSequence)
    ctx.extensions.declare(OrderPanel)
    registerOrderPanels(ctx.extensions)
    ctx.sequences.define(OfferSequence)
    registerOfferPanels(ctx.extensions)
    ctx.sequences.define(DocumentSequence)
    registerDocumentPanels(ctx.extensions)
    ctx.jobs.register(documentReminders.job as never)
    ctx.jobs.schedule(documentReminders.schedule(process.env.ATLAS_LOGISTICS_DOCUMENT_REMINDERS_CRON || '0 8 * * *'))
    ctx.jobs.register(scheduledOrders.job as never)
    ctx.jobs.schedule(scheduledOrders.schedule(process.env.ATLAS_LOGISTICS_SCHEDULES_CRON || '0 5 * * *'))
    registerInvoiceWorkPanel(ctx.extensions)
    registerSubscribers(ctx.events.subscribe)
    ctx.sequences.define(ClaimSequence)
    registerClaimPanels(ctx.extensions)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    buses = { queries: ctx.queries, commands: ctx.commands }
    stockReady = () => ctx.isModuleAvailable('stock')
    ctx.logger.info('logistics modülü hazır')
  },
})
