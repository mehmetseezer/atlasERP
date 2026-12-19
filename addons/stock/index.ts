/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { stockTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import type { StockDeps } from './application/deps.ts'
import { LOCATION_RESOURCE, WAREHOUSE_RESOURCE } from './application/deps.ts'
import { warehouseCommandHandlers, warehouseQueryHandlers } from './application/warehouses.ts'
import { locationCommandHandlers, locationQueryHandlers } from './application/locations.ts'
import { settingsCommandHandlers, settingsQueryHandlers } from './application/settings.ts'
// atlas:imports

export default defineModule({
  register(ctx) {
    const deps: StockDeps = { t: stockTables(ctx.data) }
    registerPermissions(ctx.permissions)
    ctx.customFields.target({ type: WAREHOUSE_RESOURCE, label: 'Depo' })
    ctx.customFields.target({ type: LOCATION_RESOURCE, label: 'Lokasyon' })
    const commands: unknown[] = [
      ...warehouseCommandHandlers(deps),
      ...locationCommandHandlers(deps),
      ...settingsCommandHandlers(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...warehouseQueryHandlers(deps),
      ...locationQueryHandlers(deps),
      ...settingsQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
  },
  boot(ctx) {
    ctx.logger.info('stock modülü hazır')
  },
})
