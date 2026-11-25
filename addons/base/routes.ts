import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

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
  router
    .post('/apps/:slug/activate', [AppsController, 'activate'])
    .as('apps.activate')
    .use(middleware.permission('base.system.manage'))
  router
    .post('/apps/:slug/deactivate', [AppsController, 'deactivate'])
    .as('apps.deactivate')
    .use(middleware.permission('base.system.manage'))

  // ── Central Settings Hub Routes ────────────────────────────────────────────
  router.get('/settings', [SettingsController, 'index']).as('settings.index')
  router.get('/settings/general', [SettingsController, 'general']).as('settings.general')
  router
    .post('/settings/general', [SettingsController, 'updateGeneral'])
    .as('settings.general.update')
    .use(middleware.permission('base.system.manage'))
  router
    .get('/settings/permissions', [SettingsController, 'permissions'])
    .as('settings.permissions')
  router.get('/settings/schedules', [SettingsController, 'schedules']).as('settings.schedules')
  router
    .post('/settings/schedules/:key/run', [SettingsController, 'runSchedule'])
    .as('settings.schedules.run')
    .use(middleware.permission('base.system.manage'))
  router
    .get('/settings/audit-logs', [AuditLogController, 'index'])
    .as('settings.audit_logs')
    .use(middleware.permission('base.system.manage'))

  // ── E-Posta & SMTP Bildirim Sistemi ─────────────────────────────────────────
  router
    .get('/settings/mail', [MailController, 'index'])
    .as('settings.mail')
    .use(middleware.permission('base.system.manage'))
  router
    .post('/settings/mail', [MailController, 'update'])
    .as('settings.mail.update')
    .use(middleware.permission('base.system.manage'))
  router
    .post('/settings/mail/test', [MailController, 'test'])
    .as('settings.mail.test')
    .use(middleware.permission('base.system.manage'))

  // ── Çoklu Para Birimi & TCMB Kur Motoru ─────────────────────────────────────
  router
    .get('/settings/currencies', [() => import('./controllers/currency_controller.ts'), 'index'])
    .as('settings.currencies')
  router
    .post('/settings/currencies/sync-tcmb', [
      () => import('./controllers/currency_controller.ts'),
      'syncTcmb',
    ])
    .as('settings.currencies.sync_tcmb')
  router
    .post('/settings/currencies', [() => import('./controllers/currency_controller.ts'), 'store'])
    .as('settings.currencies.store')
  router
    .post('/settings/currencies/:id', [
      () => import('./controllers/currency_controller.ts'),
      'update',
    ])
    .as('settings.currencies.update')
  router
    .post('/settings/currencies/:id/set-base', [
      () => import('./controllers/currency_controller.ts'),
      'setBase',
    ])
    .as('settings.currencies.set_base')
  router
    .get('/settings/currencies/:id/history', [
      () => import('./controllers/currency_controller.ts'),
      'history',
    ])
    .as('settings.currencies.history')
  router
    .post('/settings/currencies/:id/rates', [
      () => import('./controllers/currency_controller.ts'),
      'addRate',
    ])
    .as('settings.currencies.add_rate')
  router
    .post('/settings/currencies/rates/:id/delete', [
      () => import('./controllers/currency_controller.ts'),
      'deleteRate',
    ])
    .as('settings.currencies.delete_rate')
  router
    .get('/api/currencies/convert', [
      () => import('./controllers/currency_controller.ts'),
      'convertApi',
    ])
    .as('api.currencies.convert')
  router
    .get('/api/currencies/rates', [() => import('./controllers/currency_controller.ts'), 'listApi'])
    .as('api.currencies.rates')
  router
    .get('/api/currencies/rate-at-date', [
      () => import('./controllers/currency_controller.ts'),
      'getRateAtDateApi',
    ])
    .as('api.currencies.rate_at_date')
}
