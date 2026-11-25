import router from '@adonisjs/core/services/router'

const SalesOrderController = () => import('./controllers/sales_order_controller.ts')
const SalesSettingsController = () => import('./controllers/sales_settings_controller.ts')

export default function () {
  // ── Sales Configuration (MUST be before /:id) ──────────────────────────────
  router.get('/settings', [SalesSettingsController, 'index']).as('sales.settings.index')
  router.post('/settings', [SalesSettingsController, 'update']).as('sales.settings.update')

  // ── Sales Orders CRUD ──────────────────────────────────────────────────────
  router.get('/', [SalesOrderController, 'index']).as('sales.index')
  router.get('/create', [SalesOrderController, 'create']).as('sales.create')
  router.post('/', [SalesOrderController, 'store']).as('sales.store')
  router
    .get('/:id', [SalesOrderController, 'show'])
    .as('sales.show')
    .where('id', router.matchers.number())
  router
    .get('/:id/print', [SalesOrderController, 'print'])
    .as('sales.print')
    .where('id', router.matchers.number())
  router
    .post('/:id/confirm', [SalesOrderController, 'confirm'])
    .as('sales.confirm')
    .where('id', router.matchers.number())
  router
    .post('/:id/create-invoice', [SalesOrderController, 'createInvoice'])
    .as('sales.create_invoice')
    .where('id', router.matchers.number())
  router
    .post('/:id/cancel', [SalesOrderController, 'cancel'])
    .as('sales.cancel')
    .where('id', router.matchers.number())
}
