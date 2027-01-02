/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { accountingTables } from './infrastructure/tables.ts'
import { baseApprovals, baseReferences } from './infrastructure/adapters/base.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { financeVatDocuments, registerFinancePeriodCheck, registerInvoicePanel } from './infrastructure/adapters/finance.ts'
import { registerPayrollExtensions } from './infrastructure/adapters/payroll.ts'
import { registerStockExtensions } from './infrastructure/adapters/stock.ts'
import { registerAssetExtensions } from './infrastructure/adapters/assets.ts'
import { readSourceEvent } from './infrastructure/adapters/source-events.ts'
import { productCategories } from './infrastructure/adapters/product.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { entryPanel } from './presentation/panels.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ENTRY_SEQUENCE, type AccountingDeps } from './application/deps.ts'
import { accountHandlers } from './application/accounts.ts'
import { periodHandlers } from './application/periods.ts'
import { entryHandlers } from './application/entries.ts'
import { mappingHandlers } from './application/mapping.ts'
import { postingHandlers } from './application/posting.ts'
import { costCenterHandlers } from './application/cost-centers.ts'
import { reportHandlers } from './application/reports.ts'
import { settingsHandlers } from './application/settings.ts'
import { vatOffsetHandlers } from './application/vat-offsets.ts'
import { statementHandlers } from './application/statements.ts'
import { yearEndHandlers } from './application/year-end.ts'
import { vatReturnHandlers } from './application/vat-returns.ts'
import { recurringHandlers } from './application/recurring.ts'
import { costCenterReportHandlers } from './application/cost-center-report.ts'
import { periodCloseHandlers } from './application/period-close.ts'
import { reconciliationHandlers } from './application/reconciliation.ts'
import { taxCalendarHandlers } from './application/tax-calendar.ts'
import { openingHandlers } from './application/opening.ts'
import { accountingReminders, reminderHandlers } from './application/reminders.ts'
import { closeSources } from './infrastructure/adapters/close-sources.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    const bus = () => {
      if (!queryBus) throw new Error('accounting modülü henüz hazır değil')
      return queryBus
    }
    const commandsBus = () => {
      if (!commandBus) throw new Error('accounting modülü henüz hazır değil')
      return commandBus
    }
    const deps: AccountingDeps = {
      t: accountingTables(ctx.data),
      partners: contactsPartners(bus),
      refs: baseReferences(bus),
      products: productCategories(bus, () => available?.('product') ?? false),
      approvals: baseApprovals(commandsBus),
      vatDocuments: financeVatDocuments(bus),
      close: closeSources(bus, (id) => available?.(id) ?? false),
    }
    registerPermissions(ctx.permissions)
    registerPartnerChecks(ctx.extensions, deps.t)
    registerFinancePeriodCheck(ctx.extensions)
    registerInvoicePanel(ctx.extensions, entryPanel)
    registerPayrollExtensions(ctx.extensions, entryPanel)
    registerStockExtensions(ctx.extensions, entryPanel)
    registerAssetExtensions(ctx.extensions, entryPanel)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    ctx.sequences.define(ENTRY_SEQUENCE)
    const accounts = accountHandlers(deps)
    const periods = periodHandlers(deps)
    const entries = entryHandlers(deps)
    const mapping = mappingHandlers(deps)
    const posting = postingHandlers(deps, readSourceEvent)
    const costCenters = costCenterHandlers(deps)
    const settings = settingsHandlers(deps)
    const vatOffsets = vatOffsetHandlers(deps)
    const yearEnd = yearEndHandlers(deps)
    const vatReturns = vatReturnHandlers(deps)
    const recurring = recurringHandlers(deps)
    const tax = taxCalendarHandlers(deps)
    const opening = openingHandlers(deps)
    const commands: unknown[] = [
      ...accounts.commands,
      ...periods.commands,
      ...entries.commands,
      ...mapping.commands,
      ...posting.commands,
      ...costCenters.commands,
      ...settings.commands,
      ...vatOffsets.commands,
      ...yearEnd.commands,
      ...vatReturns.commands,
      ...recurring.commands,
      ...tax.commands,
      ...opening.commands,
      ...reminderHandlers(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...accounts.queries,
      ...periods.queries,
      ...entries.queries,
      ...mapping.queries,
      ...posting.queries,
      ...costCenters.queries,
      ...settings.queries,
      ...vatOffsets.queries,
      ...reportHandlers(deps).queries,
      ...statementHandlers(deps).queries,
      ...yearEnd.queries,
      ...vatReturns.queries,
      ...recurring.queries,
      ...costCenterReportHandlers(deps).queries,
      ...periodCloseHandlers(deps).queries,
      ...reconciliationHandlers(deps).queries,
      ...tax.queries,
      ...opening.queries,
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.jobs.register(accountingReminders.job as never)
    ctx.jobs.schedule(accountingReminders.schedule(process.env.ATLAS_ACCOUNTING_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('accounting modülü hazır')
  },
})
