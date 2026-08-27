/**
 * Stock Addon — Route Definitions
 */

import router from '@adonisjs/core/services/router'

const StockController = () => import('./controllers/stock_controller.ts')

export default function () {
  router.get('/', [StockController, 'index']).as('stock.index')
  router.get('/movements', [StockController, 'movements']).as('stock.movements')
}
