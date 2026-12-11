import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const PurchaseController = () => import('./controllers/purchase_controller.ts')
const PurchaseEnterpriseController = () => import('./controllers/purchase_enterprise_controller.ts')

export default function () {
  // ── 1. Named Enterprise Hubs & Settings (MUST be before /:id) ──────────────
  router
    .get('/overview', [PurchaseEnterpriseController, 'overview'])
    .as('purchase.overview')
    .use(middleware.permission('purchase.order.view'))

  router
    .get('/requisitions', [PurchaseEnterpriseController, 'requisitions'])
    .as('purchase.requisitions.index')
    .use(middleware.permission('purchase.order.view'))
  router
    .get('/requisitions/create', [PurchaseEnterpriseController, 'createRequisition'])
    .as('purchase.requisitions.create')
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/requisitions', [PurchaseEnterpriseController, 'storeRequisition'])
    .as('purchase.requisitions.store')
    .use(middleware.permission('purchase.order.create'))
  router
    .get('/requisitions/:id', [PurchaseEnterpriseController, 'showRequisition'])
    .as('purchase.requisitions.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/requisitions/:id/approve', [PurchaseEnterpriseController, 'approveRequisition'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))
  router
    .post('/requisitions/:id/convert', [PurchaseEnterpriseController, 'convertRequisition'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/requisitions/:id/delete', [PurchaseEnterpriseController, 'destroyRequisition'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))

  router
    .get('/rfqs', [PurchaseEnterpriseController, 'rfqs'])
    .as('purchase.rfqs.index')
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/rfqs', [PurchaseEnterpriseController, 'storeRfq'])
    .as('purchase.rfqs.store')
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/rfqs/:id/bids', [PurchaseEnterpriseController, 'storeRfqBid'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/rfqs/:id/bids/:bidId/award', [PurchaseEnterpriseController, 'awardRfqBid'])
    .where('id', router.matchers.number())
    .where('bidId', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))
  router
    .post('/rfqs/:id/delete', [PurchaseEnterpriseController, 'destroyRfq'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))

  router
    .get('/agreements', [PurchaseEnterpriseController, 'agreements'])
    .as('purchase.agreements.index')
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/agreements', [PurchaseEnterpriseController, 'storeAgreement'])
    .as('purchase.agreements.store')
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/agreements/:id/delete', [PurchaseEnterpriseController, 'destroyAgreement'])
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))

  router
    .get('/matching', [PurchaseEnterpriseController, 'matching'])
    .as('purchase.matching')
    .use(middleware.permission('purchase.order.view'))

  router
    .get('/settings', [PurchaseController, 'settings'])
    .as('purchase.settings')
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/settings', [PurchaseController, 'updateSettings'])
    .as('purchase.settings.update')
    .use(middleware.permission('purchase.order.confirm'))

  // ── 2. Core Purchase Order Operations ──────────────────────────────────────
  router
    .get('/', [PurchaseController, 'index'])
    .as('purchase.index')
    .use(middleware.permission('purchase.order.view'))
  router
    .get('/create', [PurchaseController, 'create'])
    .as('purchase.create')
    .use(middleware.permission('purchase.order.create'))
  router
    .post('/', [PurchaseController, 'store'])
    .as('purchase.store')
    .use(middleware.permission('purchase.order.create'))
  router
    .get('/:id', [PurchaseController, 'show'])
    .as('purchase.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.view'))
  router
    .get('/:id/print', [PurchaseController, 'print'])
    .as('purchase.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/:id/confirm', [PurchaseController, 'confirm'])
    .as('purchase.confirm')
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))
  router
    .post('/:id/cancel', [PurchaseController, 'cancel'])
    .as('purchase.cancel')
    .where('id', router.matchers.number())
    .use(middleware.permission('purchase.order.confirm'))
}
