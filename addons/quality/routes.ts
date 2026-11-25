import router from '@adonisjs/core/services/router'

const QualityController = () => import('./controllers/quality_controller.ts')

export default function qualityRoutes() {
  // 📊 Kalite Gösterge Paneli (Dashboard & Overview)
  router.get('/', [QualityController, 'overview']).as('quality.overview')
  router.get('/overview', [QualityController, 'overview']).as('quality.overview.index')

  // 🎯 Kalite Kontrol Noktaları / Kuralları (Quality Points)
  router.get('/points', [QualityController, 'points']).as('quality.points.index')
  router.post('/points', [QualityController, 'storePoint']).as('quality.points.store')
  router
    .post('/points/:id/delete', [QualityController, 'deletePoint'])
    .as('quality.points.delete')
    .where('id', router.matchers.number())

  // 🔬 Kalite Muayeneleri & Test Listesi (Quality Checks)
  router.get('/checks', [QualityController, 'checks']).as('quality.checks.index')
  router.post('/checks', [QualityController, 'storeCheck']).as('quality.checks.store')
  router
    .post('/checks/:id/pass', [QualityController, 'pass'])
    .as('quality.checks.pass')
    .where('id', router.matchers.number())
  router
    .post('/checks/:id/fail', [QualityController, 'fail'])
    .as('quality.checks.fail')
    .where('id', router.matchers.number())

  // ⚠️ Kalite Uyarıları & DÖF (Kanban Board)
  router.get('/alerts', [QualityController, 'alerts']).as('quality.alerts.index')
  router.post('/alerts', [QualityController, 'storeAlert']).as('quality.alerts.store')
  router
    .post('/alerts/:id/stage', [QualityController, 'updateAlertStage'])
    .as('quality.alerts.stage')
    .where('id', router.matchers.number())

  // 👥 Kalite Ekipleri (Teams)
  router.get('/teams', [QualityController, 'teams']).as('quality.teams.index')
  router.post('/teams', [QualityController, 'storeTeam']).as('quality.teams.store')
}
