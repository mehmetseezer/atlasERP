/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { salesTables } from './infrastructure/tables.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { contactsPartners } from './infrastructure/adapters/contacts.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { baseReferences } from './infrastructure/adapters/base.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { ORDER_SEQUENCE, QUOTATION_SEQUENCE, type SalesDeps } from './application/deps.ts'
import { quotationCommandHandlers, quotationQueryHandlers } from './application/quotations.ts'
import { orderCommandHandlers, orderQueryHandlers } from './application/orders.ts'
import { setupCommandHandlers, setupQueryHandlers } from './application/setup.ts'

let queries: QueryBus | undefined

export default defineModule({
  register(ctx) {
    // Cari, ürün ve base bilgisi sorgu yoluyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queries) throw new Error('sales modülü henüz hazır değil')
      return queries
    }
    const deps: SalesDeps = {
      t: salesTables(ctx.data),
      partners: contactsPartners(bus),
      products: productCatalog(bus),
      refs: baseReferences(bus),
    }
    registerPermissions(ctx.permissions)
    registerPublishers(ctx.events.publish)
    for (const handler of [
      ...quotationCommandHandlers(deps),
      ...orderCommandHandlers(deps),
      ...setupCommandHandlers(deps),
    ])
      ctx.commands.register(handler as never)
    for (const handler of [...quotationQueryHandlers(deps), ...orderQueryHandlers(deps), ...setupQueryHandlers(deps)])
      ctx.queries.register(handler as never)
    ctx.sequences.define(QUOTATION_SEQUENCE)
    ctx.sequences.define(ORDER_SEQUENCE)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    queries = ctx.queries
    ctx.logger.info('sales modülü hazır')
  },
})
