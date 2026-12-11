import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const SalesOrderController = () => import('./controllers/sales_order_controller.ts')
const SalesSettingsController = () => import('./controllers/sales_settings_controller.ts')
const SalesEnterpriseController = () => import('./controllers/sales_enterprise_controller.ts')

export default function () {
  // ── 1. Named Enterprise Hubs & Configuration (MUST be before /:id) ─────────
  router
    .get('/overview', [SalesEnterpriseController, 'overview'])
    .as('sales.overview')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))

  router
    .get('/quotations', [SalesEnterpriseController, 'quotations'])
    .as('sales.quotations.index')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .get('/quotations/create', [SalesEnterpriseController, 'createQuotation'])
    .as('sales.quotations.create')
    .use(middleware.permission('sales.order.create'))
  router
    .post('/quotations', [SalesEnterpriseController, 'storeQuotation'])
    .as('sales.quotations.store')
    .use(middleware.permission('sales.order.create'))
  router
    .get('/quotations/:id', [SalesEnterpriseController, 'showQuotation'])
    .as('sales.quotations.show')
    .where('id', router.matchers.number())
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .post('/quotations/:id/send', [SalesEnterpriseController, 'sendQuotation'])
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.create'))
  router
    .post('/quotations/:id/convert', [SalesEnterpriseController, 'convertQuotation'])
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.confirm'))
  router
    .post('/quotations/:id/delete', [SalesEnterpriseController, 'destroyQuotation'])
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.cancel'))

  router
    .get('/subscriptions', [SalesEnterpriseController, 'subscriptions'])
    .as('sales.subscriptions.index')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .post('/subscriptions', [SalesEnterpriseController, 'storeSubscription'])
    .as('sales.subscriptions.store')
    .use(middleware.permission('sales.order.create'))
  router
    .post('/subscriptions/:id/toggle', [SalesEnterpriseController, 'toggleSubscription'])
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.confirm'))
  router
    .post('/subscriptions/:id/delete', [SalesEnterpriseController, 'destroySubscription'])
    .where('id', router.matchers.number())
    .use(middleware.permission('sales.order.cancel'))

  router
    .get('/fulfillment', [SalesEnterpriseController, 'fulfillment'])
    .as('sales.fulfillment')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))

  router
    .get('/settings', [SalesSettingsController, 'index'])
    .as('sales.settings.index')
    .use(middleware.permission(['sales.order.read', 'sales.order.view']))
  router
    .post('/settings', [SalesSettingsController, 'update'])
    .as('sales.settings.update')
    .use(middleware.permission('sales.order.confirm'))

  // ── 2. Core Sales Orders CRUD ──────────────────────────────────────────────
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
