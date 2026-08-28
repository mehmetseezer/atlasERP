import router from '@adonisjs/core/services/router'

const DashboardController = () => import('./controllers/dashboard_controller.ts')
const AppsController = () => import('./controllers/apps_controller.ts')
const SettingsController = () => import('./controllers/settings_controller.ts')

export default function () {
  router.get('/', [DashboardController, 'index']).as('dashboard')
  router.get('/apps', [AppsController, 'index']).as('apps')

  // ── Central Settings Hub Routes ────────────────────────────────────────────
  router.get('/settings', [SettingsController, 'index']).as('settings.index')
  router.get('/settings/general', [SettingsController, 'general']).as('settings.general')
  router.post('/settings/general', [SettingsController, 'updateGeneral']).as('settings.general.update')
}
