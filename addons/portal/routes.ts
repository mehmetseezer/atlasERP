import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const PortalController = () => import('./controllers/portal_controller.ts')

export default function portalRoutes() {
  // 🏠 Portal Ana Sayfası (Dashboard)
  router.get('/', [PortalController, 'dashboard']).as('portal.dashboard')
  router
    .post('/switch-contact', [PortalController, 'switchContact'])
    .as('portal.switchContact')
    .use(middleware.permission('contacts.view'))

  // 📄 Teklifler & Siparişler
  router.get('/orders', [PortalController, 'orders']).as('portal.orders')
  router
    .get('/orders/:id', [PortalController, 'orderDetail'])
    .as('portal.orderDetail')
    .where('id', router.matchers.number())
  router
    .post('/orders/:id/sign', [PortalController, 'signOrder'])
    .as('portal.signOrder')
    .where('id', router.matchers.number())

  // 💰 Faturalar
  router.get('/invoices', [PortalController, 'invoices']).as('portal.invoices')

  // 🎫 Destek Biletleri
  router.get('/tickets', [PortalController, 'tickets']).as('portal.tickets')
  router.post('/tickets/new', [PortalController, 'createTicket']).as('portal.createTicket')
}
