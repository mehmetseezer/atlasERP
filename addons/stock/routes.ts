import router from '@adonisjs/core/services/router'

const StockController = () => import('./controllers/stock_controller.ts')
const StockLocationController = () => import('./controllers/stock_location_controller.ts')

export default function () {
  router.get('/', [StockController, 'index']).as('stock.index')
  router.get('/movements', [StockController, 'movements']).as('stock.movements')
  router.get('/movements/create', [StockController, 'createMovement']).as('stock.movements.create')
  router.post('/movements', [StockController, 'storeMovement']).as('stock.movements.store')

  // ── Locations Configuration CRUD ───────────────────────────────────────────
  router.get('/locations', [StockLocationController, 'index']).as('stock.locations.index')
  router.get('/locations/create', [StockLocationController, 'create']).as('stock.locations.create')
  router.post('/locations', [StockLocationController, 'store']).as('stock.locations.store')
  router.get('/locations/:id', [StockLocationController, 'show']).as('stock.locations.show')
  router.post('/locations/:id', [StockLocationController, 'update']).as('stock.locations.update')
  router.post('/locations/:id/delete', [StockLocationController, 'destroy']).as('stock.locations.destroy')
}
