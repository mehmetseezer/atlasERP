/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { accountingTables } from './infrastructure/tables.ts'
import { baseReferences } from './infrastructure/adapters/base.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { readFinanceEvent, registerFinancePeriodCheck, registerInvoicePanel } from './infrastructure/adapters/finance.ts'
import { productCategories } from './infrastructure/adapters/product.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { entryPanel } from './presentation/panels.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ENTRY_SEQUENCE, type AccountingDeps } from './application/deps.ts'
import { accountHandlers } from './application/accounts.ts'
import { periodHandlers } from './application/periods.ts'
import { entryHandlers } from './application/entries.ts'
import { mappingHandlers } from './application/mapping.ts'
import { postingHandlers } from './application/posting.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    const bus = () => {
      if (!queryBus) throw new Error('accounting modülü henüz hazır değil')
      return queryBus
    }
    const deps: AccountingDeps = {
      t: accountingTables(ctx.data),
      partners: contactsPartners(bus),
      refs: baseReferences(bus),
      products: productCategories(bus, () => available?.('product') ?? false),
    }
    registerPermissions(ctx.permissions)
    registerPartnerChecks(ctx.extensions, deps.t)
    registerFinancePeriodCheck(ctx.extensions)
    registerInvoicePanel(ctx.extensions, entryPanel)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    ctx.sequences.define(ENTRY_SEQUENCE)
    const accounts = accountHandlers(deps)
    const periods = periodHandlers(deps)
    const entries = entryHandlers(deps)
    const mapping = mappingHandlers(deps)
    const posting = postingHandlers(deps, readFinanceEvent)
    const commands: unknown[] = [
      ...accounts.commands,
      ...periods.commands,
      ...entries.commands,
      ...mapping.commands,
      ...posting.commands,
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...accounts.queries,
      ...periods.queries,
      ...entries.queries,
      ...mapping.queries,
      ...posting.queries,
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    queryBus = ctx.queries
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('accounting modülü hazır')
  },
})
