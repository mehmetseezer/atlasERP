/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { stockTables } from './infrastructure/tables.ts'
import { catalog } from './infrastructure/adapters/catalog.ts'
import { partners } from './infrastructure/adapters/partners.ts'
import { registerProductChecks } from './infrastructure/adapters/product-checks.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import type { StockDeps } from './application/deps.ts'
import { CanMoveStockOnDate, CanShip, CountPanel, ExpectedSupply, SubcontractService, ReceiptDestination, TransferPanel } from './contracts/index.ts'
import { ADJUSTMENT_RESOURCE, COUNT_RESOURCE, LOT_RESOURCE, LOCATION_RESOURCE, SEQUENCES, TRANSFER_RESOURCE, WAREHOUSE_RESOURCE } from './application/deps.ts'
import { warehouseCommandHandlers, warehouseQueryHandlers } from './application/warehouses.ts'
import { locationCommandHandlers, locationQueryHandlers } from './application/locations.ts'
import { settingsCommandHandlers, settingsQueryHandlers } from './application/settings.ts'
import { transferCommandHandlers, transferQueryHandlers } from './application/transfers.ts'
import { stockQueryHandlers } from './application/stock-queries.ts'
import { orderCommandHandlers } from './application/orders.ts'
import { productionCommandHandlers, productionQueryHandlers } from './application/production.ts'
import { quarantineCommandHandlers } from './application/quarantine.ts'
import { planningCommandHandlers, planningQueryHandlers } from './application/planning.ts'
import { subcontractCommandHandlers, subcontractQueryHandlers } from './application/subcontract.ts'
import { costAdjustCommandHandlers } from './application/cost-adjust.ts'
import { landedCostCommandHandlers } from './application/landed-cost.ts'
import { countCommandHandlers, countQueryHandlers } from './application/counts.ts'
import { reportQueryHandlers } from './application/reports.ts'
import { analysisQueryHandlers } from './application/analysis.ts'
import { alertCommandHandlers, alertJobs } from './application/alerts.ts'
import { lotHandlers } from './application/lots.ts'
import { consistencyCommandHandlers } from './application/consistency.ts'
import { valuationHandlers } from './application/valuation.ts'
import { outputCommandHandlers } from './application/output.ts'
import { reorderRuleCommandHandlers, reorderRuleQueryHandlers } from './application/reorder-rule.ts'
import { reorderRuleRefs } from './infrastructure/adapters/reorder-rule-refs.ts'
import { reorderRuleLinkQueryHandlers } from './application/reorder-rule-links.ts'
import { reorderRuleLinks } from './infrastructure/adapters/reorder-rule-links.ts'
import { reorderRuleReportQueryHandlers } from './application/reorder-rule-reports.ts'
import { pickPackCommandHandlers, pickPackQueryHandlers } from './application/pick-pack.ts'
import { periodLockHandlers } from './application/period-lock.ts'
import { replenishmentCommandHandlers, replenishmentQueryHandlers } from './application/replenishment.ts'
import { scanQueryHandlers } from './application/scan.ts'
import { transitCommandHandlers } from './application/transit.ts'
import { insightQueryHandlers } from './application/insights.ts'
import { cardQueryHandlers } from './application/card.ts'
import { adjustmentCommandHandlers, adjustmentQueryHandlers } from './application/adjustments.ts'
// atlas:imports

let queries: QueryBus | undefined
let contactsReady = () => false

export default defineModule({
  register(ctx) {
    // Ürün ve şirket bilgisi product/base sorgularıyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queries) throw new Error('stock modülü henüz hazır değil')
      return queries
    }
    const deps: StockDeps = { t: stockTables(ctx.data), catalog: catalog(bus), partners: partners(bus, () => contactsReady()) }
    registerPermissions(ctx.permissions)
    registerPublishers(ctx.events.publish)
    registerProductChecks(ctx.extensions, deps.t)
    for (const point of [CanMoveStockOnDate, CanShip, TransferPanel, CountPanel, ReceiptDestination, ExpectedSupply, SubcontractService]) ctx.extensions.declare(point)
    ctx.customFields.target({ type: WAREHOUSE_RESOURCE, label: 'Depo' })
    ctx.customFields.target({ type: LOCATION_RESOURCE, label: 'Lokasyon' })
    ctx.customFields.target({ type: TRANSFER_RESOURCE, label: 'Transfer emri' })
    ctx.customFields.target({ type: COUNT_RESOURCE, label: 'Stok sayımı' })
    ctx.customFields.target({ type: ADJUSTMENT_RESOURCE, label: 'Fire ve düzeltme fişi' })
    ctx.customFields.target({ type: LOT_RESOURCE, label: 'Lot / seri' })
    for (const s of Object.values(SEQUENCES)) ctx.sequences.define(s)
    const lots = lotHandlers(deps)
    const valuation = valuationHandlers(deps)
    const locks = periodLockHandlers(deps)
    const commands: unknown[] = [
      ...warehouseCommandHandlers(deps),
      ...locationCommandHandlers(deps),
      ...settingsCommandHandlers(deps),
      ...transferCommandHandlers(deps),
      ...orderCommandHandlers(deps),
      ...costAdjustCommandHandlers(deps),
      ...landedCostCommandHandlers(deps),
      ...productionCommandHandlers(deps),
      ...quarantineCommandHandlers(deps),
      ...planningCommandHandlers(),
      ...subcontractCommandHandlers(deps),
      ...countCommandHandlers(deps),
      ...alertCommandHandlers(deps),
      ...lots.commands,
      ...consistencyCommandHandlers(deps),
      ...outputCommandHandlers(deps),
      ...valuation.commands,
      ...reorderRuleCommandHandlers(deps.t.reorderRules, reorderRuleRefs(deps.t, bus)),
      ...pickPackCommandHandlers(deps),
      ...replenishmentCommandHandlers(deps),
      ...locks.commands,
      ...transitCommandHandlers(deps),
      ...adjustmentCommandHandlers(deps),
      // atlas:commands
    ]
    const queryHandlers: unknown[] = [
      ...warehouseQueryHandlers(deps),
      ...locationQueryHandlers(deps),
      ...settingsQueryHandlers(deps),
      ...transferQueryHandlers(deps),
      ...stockQueryHandlers(deps),
      ...countQueryHandlers(deps),
      ...reportQueryHandlers(deps),
      ...analysisQueryHandlers(deps),
      ...productionQueryHandlers(deps),
      ...planningQueryHandlers(deps),
      ...subcontractQueryHandlers(deps),
      ...lots.queries,
      ...valuation.queries,
      ...reorderRuleQueryHandlers(deps.t.reorderRules),
      ...reorderRuleLinkQueryHandlers(reorderRuleLinks(bus)),
      ...reorderRuleReportQueryHandlers(deps.t.reorderRules),
      ...pickPackQueryHandlers(deps),
      ...replenishmentQueryHandlers(deps),
      ...scanQueryHandlers(deps),
      ...locks.queries,
      ...insightQueryHandlers(deps),
      ...cardQueryHandlers(deps),
      ...adjustmentQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queryHandlers) ctx.queries.register(handler as never)
    // Bildirim taraması ve ikmal önerileri her sabah 07:00'de (ATLAS_STOCK_ALERTS_CRON ile değişir).
    const alerts = alertJobs()
    ctx.jobs.register(alerts.job as never)
    ctx.jobs.schedule(alerts.schedule(process.env.ATLAS_STOCK_ALERTS_CRON || '0 7 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queries = ctx.queries
    contactsReady = () => ctx.isModuleAvailable('contacts')
    ctx.logger.info('stock modülü hazır')
  },
})
