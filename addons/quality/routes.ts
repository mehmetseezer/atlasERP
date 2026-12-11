import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const QualityController = () => import('./controllers/quality_controller.ts')
const QualityEnterpriseController = () => import('./controllers/quality_enterprise_controller.ts')

export default function qualityRoutes() {
  // 📊 Kalite Gösterge Paneli
  router
    .get('/', [QualityController, 'overview'])
    .as('quality.overview')
    .use(middleware.permission('quality.overview.view'))
  router
    .get('/overview', [QualityController, 'overview'])
    .as('quality.overview.index')
    .use(middleware.permission('quality.overview.view'))

  // 🛡️ Karantina & Kullanım Kararı (Usage Decision)
  router
    .get('/quarantine', [QualityEnterpriseController, 'quarantine'])
    .as('quality.quarantine.index')
    .use(middleware.permission('quality.check.view'))
  router
    .post('/quarantine', [QualityEnterpriseController, 'storeQuarantine'])
    .as('quality.quarantine.store')
    .use(middleware.permission('quality.check.validate'))
  router
    .post('/quarantine/:id/decision', [QualityEnterpriseController, 'usageDecision'])
    .as('quality.quarantine.decision')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.check.validate'))

  // 📏 Cihaz Kalibrasyon Yönetimi
  router
    .get('/calibrations', [QualityEnterpriseController, 'calibrations'])
    .as('quality.calibrations.index')
    .use(middleware.permission('quality.point.manage'))
  router
    .post('/calibrations', [QualityEnterpriseController, 'storeCalibration'])
    .as('quality.calibrations.store')
    .use(middleware.permission('quality.point.manage'))
  router
    .post('/calibrations/:id/renew', [QualityEnterpriseController, 'renewCalibration'])
    .as('quality.calibrations.renew')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.point.manage'))

  // 📈 Kalite, SPC & Tedarikçi Skorlama Analitiği
  router
    .get('/analytics', [QualityEnterpriseController, 'analytics'])
    .as('quality.analytics')
    .use(middleware.permission('quality.overview.view'))

  // ⚙️ Kalite Ayarları
  router
    .get('/settings', [QualityEnterpriseController, 'settings'])
    .as('quality.settings')
    .use(middleware.permission('quality.point.manage'))
  router
    .post('/settings', [QualityEnterpriseController, 'updateSettings'])
    .as('quality.settings.update')
    .use(middleware.permission('quality.point.manage'))

  // 🎯 Kalite Kontrol Noktaları
  router
    .get('/points', [QualityController, 'points'])
    .as('quality.points.index')
    .use(middleware.permission('quality.point.manage'))
  router
    .post('/points', [QualityController, 'storePoint'])
    .as('quality.points.store')
    .use(middleware.permission('quality.point.manage'))
  router
    .post('/points/:id/delete', [QualityController, 'deletePoint'])
    .as('quality.points.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.point.manage'))

  // 🔬 Kalite Muayeneleri
  router
    .get('/checks', [QualityController, 'checks'])
    .as('quality.checks.index')
    .use(middleware.permission('quality.check.view'))
  router
    .post('/checks', [QualityController, 'storeCheck'])
    .as('quality.checks.store')
    .use(middleware.permission('quality.check.validate'))
  router
    .post('/checks/:id/pass', [QualityController, 'pass'])
    .as('quality.checks.pass')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.check.validate'))
  router
    .post('/checks/:id/fail', [QualityController, 'fail'])
    .as('quality.checks.fail')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.check.validate'))

  // ⚠️ Uygunsuzluk & DÖF
  router
    .get('/alerts', [QualityController, 'alerts'])
    .as('quality.alerts.index')
    .use(middleware.permission('quality.alert.manage'))
  router
    .post('/alerts', [QualityController, 'storeAlert'])
    .as('quality.alerts.store')
    .use(middleware.permission('quality.alert.manage'))
  router
    .post('/alerts/:id/stage', [QualityController, 'updateAlertStage'])
    .as('quality.alerts.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('quality.alert.manage'))

  // 👥 Kalite Ekipleri
  router
    .get('/teams', [QualityController, 'teams'])
    .as('quality.teams.index')
    .use(middleware.permission('quality.team.manage'))
  router
    .post('/teams', [QualityController, 'storeTeam'])
    .as('quality.teams.store')
    .use(middleware.permission('quality.team.manage'))
}
