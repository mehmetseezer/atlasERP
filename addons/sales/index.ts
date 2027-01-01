/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { salesTables } from './infrastructure/tables.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { productCosts } from './infrastructure/adapters/costs.ts'
import { baseReferences } from './infrastructure/adapters/base.ts'
import { baseApprovals } from './infrastructure/adapters/approvals.ts'
import { stockOrders } from './infrastructure/adapters/stock.ts'
import { registerInvoiceChecks, salesFinance } from './infrastructure/adapters/finance.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ORDER_SEQUENCE, QUOTATION_SEQUENCE, type SalesDeps } from './application/deps.ts'
import { quotationCommandHandlers, quotationQueryHandlers } from './application/quotations.ts'
import { orderCommandHandlers, orderDetail, orderQueryHandlers } from './application/orders.ts'
import { fulfilmentCommandHandlers, fulfilmentQueryHandlers } from './application/fulfilment.ts'
import { returnInvoicingCommandHandlers, returnInvoicingQueryHandlers } from './application/return-invoicing.ts'
import { invoicingCommandHandlers, invoicingQueryHandlers } from './application/invoicing.ts'
import { RETURN_SEQUENCE, returnCommandHandlers, returnQueryHandlers } from './application/returns.ts'
import { PROFORMA_SEQUENCE, proformaCommandHandlers, reportQueryHandlers } from './application/reports.ts'
import { marginCommandHandlers, marginQueryHandlers } from './application/margin.ts'
import { performanceQueryHandlers } from './application/performance.ts'
import { sendingCommandHandlers, sendingQueryHandlers } from './application/sending.ts'
import { outputCommandHandlers } from './application/output.ts'
import { setupCommandHandlers, setupQueryHandlers } from './application/setup.ts'
import { followUpCommandHandlers } from './application/follow-up.ts'
import { insightQueryHandlers } from './application/insights.ts'
import { quotationOutcomeQueryHandlers } from './application/quotation-outcomes.ts'
import { reminderCommandHandlers, salesReminders } from './application/reminders.ts'
import { SalesOrderPanel } from './contracts/index.ts'
import { teamCommandHandlers, teamQueryHandlers } from './application/team.ts'
import { teamRefs } from './infrastructure/adapters/team-refs.ts'
import { teamLineRefs } from './infrastructure/adapters/team-line-refs.ts'
import { teamLinkQueryHandlers } from './application/team-links.ts'
import { teamLinks } from './infrastructure/adapters/team-links.ts'
import { teamReportQueryHandlers } from './application/team-reports.ts'
import { targetCommandHandlers, targetQueryHandlers } from './application/target.ts'
import { targetRefs } from './infrastructure/adapters/target-refs.ts'
import { targetLinkQueryHandlers } from './application/target-links.ts'
import { targetLinks } from './infrastructure/adapters/target-links.ts'
import { targetReportQueryHandlers } from './application/target-reports.ts'
import { discountAgreementCommandHandlers, discountAgreementQueryHandlers } from './application/discount-agreement.ts'
import { discountAgreementRefs } from './infrastructure/adapters/discount-agreement-refs.ts'
import { discountAgreementLinkQueryHandlers } from './application/discount-agreement-links.ts'
import { discountAgreementLinks } from './infrastructure/adapters/discount-agreement-links.ts'
import { discountAgreementReportQueryHandlers } from './application/discount-agreement-reports.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Cari, ürün ve base bilgisi sorgu yoluyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('sales modülü henüz hazır değil')
      return queryBus
    }
    const commandsBus = () => {
      if (!commandBus) throw new Error('sales modülü henüz hazır değil')
      return commandBus
    }
    const modules = { has: (id: 'stock' | 'finance') => available?.(id) ?? false }
    const deps: SalesDeps = {
      t: salesTables(ctx.data),
      partners: contactsPartners(bus),
      products: productCatalog(bus),
      costs: productCosts(bus, modules),
      refs: baseReferences(bus),
      approvals: baseApprovals(commandsBus),
      finance: salesFinance(bus, commandsBus, modules),
      modules,
      stock: stockOrders(commandsBus, bus),
    }
    registerPermissions(ctx.permissions)
    ctx.extensions.declare(SalesOrderPanel)
    registerPartnerChecks(ctx.extensions, deps.t)
    registerInvoiceChecks(ctx.extensions, deps.t)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    const commands: unknown[] = [
      ...quotationCommandHandlers(deps),
      ...orderCommandHandlers(deps),
      ...fulfilmentCommandHandlers(deps, orderDetail),
      ...invoicingCommandHandlers(deps),
      ...returnInvoicingCommandHandlers(deps),
      ...returnCommandHandlers(deps),
      ...proformaCommandHandlers(deps),
      ...outputCommandHandlers(deps),
      ...setupCommandHandlers(deps),
      ...marginCommandHandlers(deps),
      ...sendingCommandHandlers(deps),
      ...followUpCommandHandlers(deps),
      ...reminderCommandHandlers(deps),
      ...teamCommandHandlers(deps.t.teams, deps.t.teamLines, teamRefs(bus), teamLineRefs(bus)),
      ...targetCommandHandlers(deps.t.targets, deps.t.targetLines, targetRefs(deps.t, bus)),
      ...discountAgreementCommandHandlers(deps.t.discountAgreements, discountAgreementRefs(bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...quotationQueryHandlers(deps),
      ...orderQueryHandlers(deps),
      ...fulfilmentQueryHandlers(deps),
      ...invoicingQueryHandlers(deps),
      ...returnInvoicingQueryHandlers(deps),
      ...setupQueryHandlers(deps),
      ...returnQueryHandlers(deps),
      ...reportQueryHandlers(deps),
      ...marginQueryHandlers(deps),
      ...performanceQueryHandlers(deps),
      ...sendingQueryHandlers(deps),
      ...insightQueryHandlers(deps),
      ...quotationOutcomeQueryHandlers(deps),
      ...teamQueryHandlers(deps.t.teams, deps.t.teamLines),
      ...teamLinkQueryHandlers(teamLinks(bus)),
      ...teamReportQueryHandlers(deps.t.teams),
      ...targetQueryHandlers(deps.t.targets, deps.t.targetLines),
      ...targetLinkQueryHandlers(targetLinks(bus)),
      ...targetReportQueryHandlers(deps.t.targets),
      ...discountAgreementQueryHandlers(deps.t.discountAgreements),
      ...discountAgreementLinkQueryHandlers(discountAgreementLinks(bus)),
      ...discountAgreementReportQueryHandlers(deps.t.discountAgreements),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(QUOTATION_SEQUENCE)
    ctx.sequences.define(ORDER_SEQUENCE)
    ctx.sequences.define(RETURN_SEQUENCE)
    ctx.sequences.define(PROFORMA_SEQUENCE)
    ctx.jobs.register(salesReminders.job as never)
    ctx.jobs.schedule(salesReminders.schedule(process.env.ATLAS_SALES_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('sales modülü hazır')
  },
})
