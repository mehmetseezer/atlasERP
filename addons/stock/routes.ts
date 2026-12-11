import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const StockController = () => import('./controllers/stock_controller.ts')
const StockLocationController = () => import('./controllers/stock_location_controller.ts')
const StockSettingsController = () => import('./controllers/stock_settings_controller.ts')
const StockEnterpriseController = () => import('./controllers/stock_enterprise_controller.ts')

export default function () {
  // ── Stock Settings ──────────────────────────────────────────────────────────
  router
    .get('/settings', [StockSettingsController, 'index'])
    .as('stock.settings.index')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/settings', [StockSettingsController, 'update'])
    .as('stock.settings.update')
    .use(middleware.permission('stock.location.manage'))

  router
    .get('/', [StockController, 'index'])
    .as('stock.index')
    .use(middleware.permission('stock.inventory.view'))

  // Enterprise WMS Workspaces: On-Hand Quants, Scrap & Valuation/ABC
  router
    .get('/quants', [StockEnterpriseController, 'quants'])
    .as('stock.quants')
    .use(middleware.permission('stock.inventory.view'))
  router
    .get('/scraps', [StockEnterpriseController, 'scraps'])
    .as('stock.scraps')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/scraps', [StockEnterpriseController, 'storeScrap'])
    .as('stock.scraps.store')
    .use(middleware.permission('stock.move.create'))
  router
    .post('/scraps/:id/validate', [StockEnterpriseController, 'validateScrap'])
    .as('stock.scraps.validate')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.move.create'))
  router
    .get('/valuation', [StockEnterpriseController, 'valuation'])
    .as('stock.valuation')
    .use(middleware.permission('stock.inventory.view'))
  router
    .get('/movements', [StockController, 'movements'])
    .as('stock.movements')
    .use(middleware.permission('stock.inventory.view'))
  router
    .get('/movements/create', [StockController, 'createMovement'])
    .as('stock.movements.create')
    .use(middleware.permission('stock.move.create'))
  router
    .post('/movements', [StockController, 'storeMovement'])
    .as('stock.movements.store')
    .use(middleware.permission('stock.move.create'))

  // 🚚 Dahili Depo Transferleri (Internal Transfers)
  router
    .get('/transfers', [StockController, 'transfers'])
    .as('stock.transfers')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/transfers', [StockController, 'storeTransfer'])
    .as('stock.transfers.store')
    .use(middleware.permission('stock.move.create'))
  router
    .post('/transfers/:id/validate', [StockController, 'validateTransfer'])
    .as('stock.transfers.validate')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.move.create'))
  router
    .post('/transfers/:id/cancel', [StockController, 'cancelTransfer'])
    .as('stock.transfers.cancel')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.move.create'))

  // 📦 Stok Sayımı & Düzeltmesi (Inventory Adjustment)
  router
    .get('/adjustments', [StockController, 'adjustments'])
    .as('stock.adjustments')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/adjustments', [StockController, 'applyAdjustment'])
    .as('stock.adjustments.apply')
    .use(middleware.permission('stock.move.create'))

  // 🏷️ Lot ve Seri Numaraları & SKT Takibi
  router
    .get('/lots', [StockController, 'lots'])
    .as('stock.lots')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/lots', [StockController, 'storeLot'])
    .as('stock.lots.store')
    .use(middleware.permission('stock.move.create'))
  router
    .get('/lots/:id/traceability', [StockController, 'lotTraceability'])
    .as('stock.lots.traceability')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.inventory.view'))

  // ⚡ Otomatik İkmal Kuralları (Reordering Rules / Min-Max)
  router
    .get('/orderpoints', [StockController, 'orderpoints'])
    .as('stock.orderpoints')
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/orderpoints', [StockController, 'storeOrderpoint'])
    .as('stock.orderpoints.store')
    .use(middleware.permission('stock.location.manage'))
  router
    .post('/orderpoints/run', [StockController, 'runReordering'])
    .as('stock.orderpoints.run')
    .use(middleware.permission('stock.move.create'))
  router
    .post('/orderpoints/:id/delete', [StockController, 'deleteOrderpoint'])
    .as('stock.orderpoints.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.location.manage'))

  // ── Locations Configuration CRUD ───────────────────────────────────────────
  router
    .get('/locations', [StockLocationController, 'index'])
    .as('stock.locations.index')
    .use(middleware.permission('stock.inventory.view'))
  router
    .get('/locations/create', [StockLocationController, 'create'])
    .as('stock.locations.create')
    .use(middleware.permission('stock.location.manage'))
  router
    .post('/locations', [StockLocationController, 'store'])
    .as('stock.locations.store')
    .use(middleware.permission('stock.location.manage'))
  router
    .get('/locations/:id', [StockLocationController, 'show'])
    .as('stock.locations.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.inventory.view'))
  router
    .post('/locations/:id', [StockLocationController, 'update'])
    .as('stock.locations.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.location.manage'))
  router
    .post('/locations/:id/delete', [StockLocationController, 'destroy'])
    .as('stock.locations.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('stock.location.manage'))
}
