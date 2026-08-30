import router from '@adonisjs/core/services/router'

const DashboardController = () => import('./controllers/dashboard_controller.ts')
const AppsController = () => import('./controllers/apps_controller.ts')
const SettingsController = () => import('./controllers/settings_controller.ts')
const AuditLogController = () => import('./controllers/audit_log_controller.ts')
const MailController = () => import('./controllers/mail_controller.ts')

export default function () {
  router.get('/', [DashboardController, 'index']).as('dashboard')

  // ── Addon / Apps Management ────────────────────────────────────────────────
  router.get('/apps', [AppsController, 'index']).as('apps.index')
  router.get('/apps/:slug', [AppsController, 'show']).as('apps.show')
  router.post('/apps/:slug/activate', [AppsController, 'activate']).as('apps.activate')
  router.post('/apps/:slug/deactivate', [AppsController, 'deactivate']).as('apps.deactivate')

  // ── Central Settings Hub Routes ────────────────────────────────────────────
  router.get('/settings', [SettingsController, 'index']).as('settings.index')
  router.get('/settings/general', [SettingsController, 'general']).as('settings.general')
  router.post('/settings/general', [SettingsController, 'updateGeneral']).as('settings.general.update')
  router.get('/settings/audit-logs', [AuditLogController, 'index']).as('settings.audit_logs')

  // ── E-Posta & SMTP Bildirim Sistemi ─────────────────────────────────────────
  router.get('/settings/mail', [MailController, 'index']).as('settings.mail')
  router.post('/settings/mail', [MailController, 'update']).as('settings.mail.update')
  router.post('/settings/mail/test', [MailController, 'test']).as('settings.mail.test')
}
