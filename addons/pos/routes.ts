import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const PosController = () => import('./controllers/pos_controller.ts')

export default function posRoutes() {
  // 🖥️ Dokunmatik POS Terminali (Ana Görünüm)
  router
    .get('/', [PosController, 'terminal'])
    .as('pos.terminal')
    .use(middleware.permission('pos.terminal.use'))

  // ⚡ Satış Tamamlama & Fiş Kesme
  router
    .post('/checkout', [PosController, 'checkout'])
    .as('pos.checkout')
    .use(middleware.permission('pos.terminal.use'))

  // 📊 Kasa Oturumları & Z-Raporları
  router
    .get('/sessions', [PosController, 'sessions'])
    .as('pos.sessions')
    .use(middleware.permission('pos.terminal.use'))
  router
    .post('/sessions/open', [PosController, 'openSession'])
    .as('pos.sessions.open')
    .use(middleware.permission('pos.terminal.use'))
  router
    .post('/sessions/:id/close', [PosController, 'closeSession'])
    .as('pos.sessions.close')
    .where('id', router.matchers.number())
    .use(middleware.permission('pos.z_report.generate'))
}
