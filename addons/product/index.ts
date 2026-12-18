/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { productTables } from './infrastructure/tables.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { baseUnits } from './infrastructure/adapters/base-units.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import type { ProductDeps } from './application/deps.ts'
import { setupCommandHandlers, setupQueryHandlers } from './application/setup.ts'
import {
  CATEGORY_RESOURCE,
  PRODUCT_SEQUENCE,
  TEMPLATE_RESOURCE,
  VARIANT_RESOURCE,
  productCommandHandlers,
  productQueryHandlers,
} from './application/products.ts'
import { ProductTypeChangeCheck } from './contracts/index.ts'

let queries: QueryBus | undefined

export default defineModule({
  register(ctx) {
    const deps: ProductDeps = {
      t: productTables(ctx.data),
      // base birimleri base sorgularıyla okunur; sorgu yolu boot'ta bağlanır.
      units: baseUnits(() => {
        if (!queries) throw new Error('product modülü henüz hazır değil')
        return queries
      }),
    }
    registerPermissions(ctx.permissions)
    ctx.extensions.declare(ProductTypeChangeCheck)
    ctx.customFields.target({ type: TEMPLATE_RESOURCE, label: 'Ürün' })
    ctx.customFields.target({ type: VARIANT_RESOURCE, label: 'Ürün varyantı' })
    ctx.customFields.target({ type: CATEGORY_RESOURCE, label: 'Ürün kategorisi' })
    registerPublishers(ctx.events.publish)
    for (const handler of [...productCommandHandlers(deps), ...setupCommandHandlers(deps)])
      ctx.commands.register(handler as never)
    for (const handler of [...productQueryHandlers(deps), ...setupQueryHandlers(deps)])
      ctx.queries.register(handler as never)
    ctx.sequences.define(PRODUCT_SEQUENCE)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    queries = ctx.queries
    ctx.logger.info('product modülü hazır')
  },
})
