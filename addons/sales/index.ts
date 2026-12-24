/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { salesTables } from './infrastructure/tables.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { baseReferences } from './infrastructure/adapters/base.ts'
import { baseApprovals } from './infrastructure/adapters/approvals.ts'
import { stockOrders } from './infrastructure/adapters/stock.ts'
import { registerInvoiceChecks, salesFinance } from './infrastructure/adapters/finance.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ORDER_SEQUENCE, QUOTATION_SEQUENCE, type SalesDeps } from './application/deps.ts'
import { quotationCommandHandlers, quotationQueryHandlers } from './application/quotations.ts'
import { orderCommandHandlers, orderDetail, orderQueryHandlers } from './application/orders.ts'
import { fulfilmentCommandHandlers, fulfilmentQueryHandlers } from './application/fulfilment.ts'
import { returnInvoicingCommandHandlers, returnInvoicingQueryHandlers } from './application/return-invoicing.ts'
import { invoicingCommandHandlers, invoicingQueryHandlers } from './application/invoicing.ts'
import { RETURN_SEQUENCE, returnCommandHandlers, returnQueryHandlers } from './application/returns.ts'
import { PROFORMA_SEQUENCE, proformaCommandHandlers, reportQueryHandlers } from './application/reports.ts'
import { outputCommandHandlers } from './application/output.ts'
import { setupCommandHandlers, setupQueryHandlers } from './application/setup.ts'

let queries: QueryBus | undefined
let commands: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Cari, ürün ve base bilgisi sorgu yoluyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queries) throw new Error('sales modülü henüz hazır değil')
      return queries
    }
    const commandBus = () => {
      if (!commands) throw new Error('sales modülü henüz hazır değil')
      return commands
    }
    const modules = { has: (id: 'stock' | 'finance') => available?.(id) ?? false }
    const deps: SalesDeps = {
      t: salesTables(ctx.data),
      partners: contactsPartners(bus),
      products: productCatalog(bus),
      refs: baseReferences(bus),
      approvals: baseApprovals(commandBus),
      finance: salesFinance(bus, commandBus, modules),
      modules,
      stock: stockOrders(commandBus, bus),
    }
    registerPermissions(ctx.permissions)
    registerPartnerChecks(ctx.extensions, deps.t)
    registerInvoiceChecks(ctx.extensions, deps.t)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    for (const handler of [
      ...quotationCommandHandlers(deps),
      ...orderCommandHandlers(deps),
      ...fulfilmentCommandHandlers(deps, orderDetail),
      ...invoicingCommandHandlers(deps),
      ...returnInvoicingCommandHandlers(deps),
      ...returnCommandHandlers(deps),
      ...proformaCommandHandlers(deps),
      ...outputCommandHandlers(deps),
      ...setupCommandHandlers(deps),
    ])
      ctx.commands.register(handler as never)
    for (const handler of [
      ...quotationQueryHandlers(deps),
      ...orderQueryHandlers(deps),
      ...fulfilmentQueryHandlers(deps),
      ...invoicingQueryHandlers(deps),
      ...returnInvoicingQueryHandlers(deps),
      ...setupQueryHandlers(deps),
      ...returnQueryHandlers(deps),
      ...reportQueryHandlers(deps),
    ])
      ctx.queries.register(handler as never)
    ctx.sequences.define(QUOTATION_SEQUENCE)
    ctx.sequences.define(ORDER_SEQUENCE)
    ctx.sequences.define(RETURN_SEQUENCE)
    ctx.sequences.define(PROFORMA_SEQUENCE)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    queries = ctx.queries
    commands = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('sales modülü hazır')
  },
})
