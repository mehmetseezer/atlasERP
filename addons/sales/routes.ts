import router from '@adonisjs/core/services/router'

const SalesOrderController = () => import('./controllers/sales_order_controller.ts')

export default function () {
  router.get('/', [SalesOrderController, 'index']).as('sales.index')
  router.get('/create', [SalesOrderController, 'create']).as('sales.create')
  router.get('/:id', [SalesOrderController, 'show']).as('sales.show')
}
