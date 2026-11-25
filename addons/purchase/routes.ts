import router from '@adonisjs/core/services/router'

const PurchaseController = () => import('./controllers/purchase_controller.ts')

export default function () {
  // ── 1. Ayar Rotaları (Sabit rotalar parametreli rotalardan önce gelir) ────
  router.get('/settings', [PurchaseController, 'settings']).as('purchase.settings')
  router.post('/settings', [PurchaseController, 'updateSettings']).as('purchase.settings.update')

  // ── 2. Operasyonel & Durum Rotaları ───────────────────────────────────────
  router.get('/', [PurchaseController, 'index']).as('purchase.index')
  router.get('/create', [PurchaseController, 'create']).as('purchase.create')
  router.post('/', [PurchaseController, 'store']).as('purchase.store')
  router
    .get('/:id', [PurchaseController, 'show'])
    .as('purchase.show')
    .where('id', router.matchers.number())
  router
    .get('/:id/print', [PurchaseController, 'print'])
    .as('purchase.print')
    .where('id', router.matchers.number())
  router
    .post('/:id/confirm', [PurchaseController, 'confirm'])
    .as('purchase.confirm')
    .where('id', router.matchers.number())
  router
    .post('/:id/cancel', [PurchaseController, 'cancel'])
    .as('purchase.cancel')
    .where('id', router.matchers.number())
}
