import router from '@adonisjs/core/services/router'

const StockController = () => import('./controllers/stock_controller.ts')
const StockLocationController = () => import('./controllers/stock_location_controller.ts')
const StockSettingsController = () => import('./controllers/stock_settings_controller.ts')

export default function () {
  // ── Stock Settings ──────────────────────────────────────────────────────────
  router.get('/settings', [StockSettingsController, 'index']).as('stock.settings.index')
  router.post('/settings', [StockSettingsController, 'update']).as('stock.settings.update')

  router.get('/', [StockController, 'index']).as('stock.index')
  router.get('/movements', [StockController, 'movements']).as('stock.movements')
  router.get('/movements/create', [StockController, 'createMovement']).as('stock.movements.create')
  router.post('/movements', [StockController, 'storeMovement']).as('stock.movements.store')

  // 📦 Stok Sayımı & Düzeltmesi (Inventory Adjustment)
  router.get('/adjustments', [StockController, 'adjustments']).as('stock.adjustments')
  router.post('/adjustments', [StockController, 'applyAdjustment']).as('stock.adjustments.apply')

  // 🏷️ Lot ve Seri Numaraları & SKT Takibi
  router.get('/lots', [StockController, 'lots']).as('stock.lots')
  router.post('/lots', [StockController, 'storeLot']).as('stock.lots.store')

  // ⚡ Otomatik İkmal Kuralları (Reordering Rules / Min-Max)
  router.get('/orderpoints', [StockController, 'orderpoints']).as('stock.orderpoints')
  router.post('/orderpoints', [StockController, 'storeOrderpoint']).as('stock.orderpoints.store')
  router.post('/orderpoints/run', [StockController, 'runReordering']).as('stock.orderpoints.run')
  router.post('/orderpoints/:id/delete', [StockController, 'deleteOrderpoint']).as('stock.orderpoints.delete')

  // ── Locations Configuration CRUD ───────────────────────────────────────────
  router.get('/locations', [StockLocationController, 'index']).as('stock.locations.index')
  router.get('/locations/create', [StockLocationController, 'create']).as('stock.locations.create')
  router.post('/locations', [StockLocationController, 'store']).as('stock.locations.store')
  router.get('/locations/:id', [StockLocationController, 'show']).as('stock.locations.show')
  router.post('/locations/:id', [StockLocationController, 'update']).as('stock.locations.update')
  router.post('/locations/:id/delete', [StockLocationController, 'destroy']).as('stock.locations.destroy')
}

