import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const SalesOrderController = () => import('./controllers/sales_order_controller.ts')
const SalesSettingsController = () => import('./controllers/sales_settings_controller.ts')

export default function () {
  // ── Sales Configuration (MUST be before /:id) ──────────────────────────────
  router
    .get('/settings', [SalesSettingsController, 'index'])
    .as('sales.settings.index')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .post('/settings', [SalesSettingsController, 'update'])
    .as('sales.settings.update')
    .use(middleware.permission('sales.order.confirm'))

  // ── Sales Orders CRUD ──────────────────────────────────────────────────────
  router
    .get('/', [SalesOrderController, 'index'])
    .as('sales.index')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .get('/create', [SalesOrderController, 'create'])
    .as('sales.create')
    .use(middleware.permission('sales.order.create'))
  router
    .post('/', [SalesOrderController, 'store'])
    .as('sales.store')
    .use(middleware.permission('sales.order.create'))
  router
    .get('/:id', [SalesOrderController, 'show'])
    .as('sales.show')
    .where('id', router.matchers.number())
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .get('/:id/print', [SalesOrderController, 'print'])
    .as('sales.print')
    .where('id', router.matchers.number())
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .post('/:id/confirm', [SalesOrderController, 'confirm'])
    .as('sales.confirm')
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.confirm'))
  router
    .post('/:id/create-invoice', [SalesOrderController, 'createInvoice'])
    .as('sales.create_invoice')
    .where('id', router.matchers.number())
    .use(middleware.permission(['invoicing.invoice.create', 'sales.order.confirm']))
  router
    .post('/:id/cancel', [SalesOrderController, 'cancel'])
    .as('sales.cancel')
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.cancel'))
}
