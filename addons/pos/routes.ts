import router from '@adonisjs/core/services/router'

const PosController = () => import('./controllers/pos_controller.ts')

export default function posRoutes() {
  // 🖥️ Dokunmatik POS Terminali (Ana Görünüm)
  router.get('/', [PosController, 'terminal']).as('pos.terminal')

  // ⚡ Satış Tamamlama & Fiş Kesme
  router.post('/checkout', [PosController, 'checkout']).as('pos.checkout')

  // 📊 Kasa Oturumları & Z-Raporları
  router.get('/sessions', [PosController, 'sessions']).as('pos.sessions')
  router.post('/sessions/open', [PosController, 'openSession']).as('pos.sessions.open')
  router
    .post('/sessions/:id/close', [PosController, 'closeSession'])
    .as('pos.sessions.close')
    .where('id', router.matchers.number())
}
