import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const PurchaseController = () => import('./controllers/purchase_controller.ts')

export default function () {
  // ── 1. Ayar Rotaları (Sabit rotalar parametreli rotalardan önce gelir) ────
  router
    .get('/settings', [PurchaseController, 'settings'])
    .as('purchase.settings')
    .use(middleware.permission('purchase.order.view'))
  router
    .post('/settings', [PurchaseController, 'updateSettings'])
    .as('purchase.settings.update')
    .use(middleware.permission('purchase.order.confirm'))

  // ── 2. Operasyonel & Durum Rotaları ───────────────────────────────────────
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
