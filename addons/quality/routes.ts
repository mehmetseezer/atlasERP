import router from '@adonisjs/core/services/router'

const QualityController = () => import('./controllers/quality_controller.ts')

export default function qualityRoutes() {
  // 📊 Kalite Kontrol Muayeneleri & Test Noktaları
  router.get('/', [QualityController, 'index']).as('quality.index')
  router.get('/checks', [QualityController, 'index']).as('quality.checks.index')
  router.post('/checks', [QualityController, 'store']).as('quality.checks.store')
  router.post('/checks/:id/pass', [QualityController, 'pass']).as('quality.checks.pass').where('id', router.matchers.number())
  router.post('/checks/:id/fail', [QualityController, 'fail']).as('quality.checks.fail').where('id', router.matchers.number())

  // ⚠️ Kalite Uyarıları & DÖF (Corrective Actions)
  router.get('/alerts', [QualityController, 'alerts']).as('quality.alerts.index')
  router.post('/alerts', [QualityController, 'storeAlert']).as('quality.alerts.store')
}
