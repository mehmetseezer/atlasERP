/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, localDate, type CommandBus, type QueryBus } from '@atlas/sdk'
import { purchaseTables } from './infrastructure/tables.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { baseApprovals, baseReferences } from './infrastructure/adapters/base.ts'
import { financeBills } from './infrastructure/adapters/bills.ts'
import { ExpectedSupply, SubcontractService, stockWarehouses } from './infrastructure/adapters/stock.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ORDER_RESOURCE, ORDER_SEQUENCE, type PurchaseDeps } from './application/deps.ts'
import { supplierPriceCommandHandlers, supplierPriceQueryHandlers } from './application/supplier-prices.ts'
import { combineHooks, orderCommandHandlers, orderQueryHandlers } from './application/orders.ts'
import { settingsCommandHandlers, settingsQueryHandlers } from './application/settings.ts'
import { receiptCommandHandlers, receiptHooks } from './application/receipts.ts'
import { billingCommandHandlers, billingHooks, billingQueryHandlers } from './application/billing.ts'
import { returnBillingCommandHandlers, returnBillingQueryHandlers } from './application/return-billing.ts'
import { RETURN_RESOURCE, RETURN_SEQUENCE, returnCommandHandlers, returnQueryHandlers } from './application/returns.ts'
import {
  REQUISITION_RESOURCE,
  REQUISITION_SEQUENCE,
  afterPoolOrders,
  requisitionCommandHandlers,
  requisitionHooks,
  requisitionQueryHandlers,
} from './application/requisitions.ts'
import { matchCommandHandlers, matchQueryHandlers } from './application/match.ts'
import { followUpCommandHandlers } from './application/follow-up.ts'
import { insightQueryHandlers } from './application/insights.ts'
import { poolCommandHandlers, poolQueryHandlers } from './application/pool.ts'
import { sendingCommandHandlers, sendingQueryHandlers } from './application/sending.ts'
import { purchaseReminders, reminderCommandHandlers } from './application/reminders.ts'
import { reportQueryHandlers } from './application/reports.ts'
import { RFQ_SEQUENCE, rfqCommandHandlers, rfqQueryHandlers } from './application/rfqs.ts'
import {
  AGREEMENT_RESOURCE,
  AGREEMENT_SEQUENCE,
  agreementCommandHandlers,
  agreementHooks,
  agreementQueryHandlers,
} from './application/agreements.ts'
import { reorderCommandHandlers, reorderQueryHandlers } from './application/reorder.ts'
import { expectedLines, supplierLeadDays } from './application/expected-supply.ts'
import { subcontractCommandHandlers, subcontractHooks, subcontractServices } from './application/subcontracts.ts'
import { IMPORT_RESOURCE, IMPORT_SEQUENCE, importCommandHandlers, importQueryHandlers } from './application/imports.ts'
import { scoreCommandHandlers, scoreQueryHandlers } from './application/scores.ts'
import { PurchaseOrderPanel } from './contracts/index.ts'
// atlas:imports

let queries: QueryBus | undefined
let commands: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Cari, ürün ve base bilgisi sorgu yoluyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queries) throw new Error('purchase modülü henüz hazır değil')
      return queries
    }
    const commandBus = () => {
      if (!commands) throw new Error('purchase modülü henüz hazır değil')
      return commands
    }
    const deps: PurchaseDeps = {
      t: purchaseTables(ctx.data),
      partners: contactsPartners(bus),
      products: productCatalog(bus),
      refs: baseReferences(bus),
      approvals: baseApprovals(commandBus),
      modules: { has: (id) => available?.(id) ?? false },
      warehouses: stockWarehouses(bus, commandBus),
      bills: financeBills(bus, commandBus),
    }
    registerPermissions(ctx.permissions)
    ctx.extensions.declare(PurchaseOrderPanel)
    registerPartnerChecks(ctx.extensions, deps.t)
    ctx.extensions.provide(ExpectedSupply, async (_input, x) => ({ supplies: await expectedLines(deps), leadDays: await supplierLeadDays(deps, localDate(x.now())) }))
    ctx.extensions.provide(SubcontractService, (input, x) => subcontractServices(deps, input, localDate(x.now())))
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    ctx.customFields.target({ type: ORDER_RESOURCE, label: 'Satın alma siparişi' })
    ctx.customFields.target({ type: RETURN_RESOURCE, label: 'Satın alma iadesi' })
    ctx.customFields.target({ type: IMPORT_RESOURCE, label: 'İthalat dosyası' })
    ctx.customFields.target({ type: REQUISITION_RESOURCE, label: 'Satın alma talebi' })
    ctx.customFields.target({ type: AGREEMENT_RESOURCE, label: 'Çerçeve sözleşme' })
    ctx.sequences.define(ORDER_SEQUENCE)
    ctx.sequences.define(RETURN_SEQUENCE)
    ctx.sequences.define(IMPORT_SEQUENCE)
    ctx.sequences.define(REQUISITION_SEQUENCE)
    ctx.sequences.define(RFQ_SEQUENCE)
    ctx.sequences.define(AGREEMENT_SEQUENCE)
    const commandHandlers: unknown[] = [
      ...supplierPriceCommandHandlers(deps),
      ...orderCommandHandlers(deps, combineHooks(billingHooks(), receiptHooks(), requisitionHooks(), agreementHooks(), subcontractHooks())),
      ...followUpCommandHandlers(deps),
      ...sendingCommandHandlers(deps),
      ...reminderCommandHandlers(deps),
      ...requisitionCommandHandlers(deps),
      ...poolCommandHandlers(deps, (ctx, ids, orders) => afterPoolOrders(deps, ctx, ids, orders)),
      ...matchCommandHandlers(deps),
      ...rfqCommandHandlers(deps),
      ...agreementCommandHandlers(deps),
      ...reorderCommandHandlers(deps),
      ...subcontractCommandHandlers(deps),
      ...scoreCommandHandlers(deps),
      ...receiptCommandHandlers(deps),
      ...billingCommandHandlers(deps),
      ...returnCommandHandlers(deps),
      ...returnBillingCommandHandlers(deps),
      ...importCommandHandlers(deps),
      ...settingsCommandHandlers(deps),
      // atlas:commands
    ]
    const queryHandlers: unknown[] = [
      ...supplierPriceQueryHandlers(deps),
      ...orderQueryHandlers(deps),
      ...insightQueryHandlers(deps),
      ...sendingQueryHandlers(deps),
      ...billingQueryHandlers(deps),
      ...returnQueryHandlers(deps),
      ...returnBillingQueryHandlers(deps),
      ...requisitionQueryHandlers(deps),
      ...poolQueryHandlers(deps),
      ...matchQueryHandlers(deps),
      ...rfqQueryHandlers(deps),
      ...agreementQueryHandlers(deps),
      ...reorderQueryHandlers(deps),
      ...scoreQueryHandlers(deps),
      ...reportQueryHandlers(deps),
      ...importQueryHandlers(deps),
      ...settingsQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commandHandlers) ctx.commands.register(handler as never)
    for (const handler of queryHandlers) ctx.queries.register(handler as never)
    ctx.jobs.register(purchaseReminders.job as never)
    ctx.jobs.schedule(purchaseReminders.schedule(process.env.ATLAS_PURCHASE_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queries = ctx.queries
    commands = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('purchase modülü hazır')
  },
})
