/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file defines HTTP routes for authentication.
| All other routes are registered dynamically by the addon system.
|
*/

import { middleware } from '#start/kernel'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

/**
 * Auth routes — login, signup (guest only)
 */
router
  .group(() => {
    router.get('signup', [controllers.NewAccount, 'create']).as('new_account.create')
    router.post('signup', [controllers.NewAccount, 'store']).as('new_account.store')

    router.get('login', [controllers.Session, 'create']).as('session.create')
    router.post('login', [controllers.Session, 'store']).as('session.store')
  })
  .use(middleware.guest())

/**
 * Auth routes — logout (authenticated only)
 */
router
  .group(() => {
    router.post('logout', [controllers.Session, 'destroy']).as('session.destroy')
  })
  .use(middleware.auth())

/**
 * 🏥 System Health & Readiness Probe (Docker / Kubernetes / Monitoring)
 */
router.get('/health', async ({ response }) => {
  const startTime = Date.now()
  let dbStatus = 'healthy'
  let dbLatencyMs = 0

  try {
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const t0 = Date.now()
    await db.rawQuery('SELECT 1')
    dbLatencyMs = Date.now() - t0
  } catch (error) {
    dbStatus = 'unhealthy'
  }

  const memory = process.memoryUsage()
  const activeCount = addonManager.getAllDescriptors().filter((d) => d.manifest.active).length
  const totalCount = addonManager.getAllDescriptors().length

  const isHealthy = dbStatus === 'healthy'

  return response.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    latencyMs: Date.now() - startTime,
    database: {
      status: dbStatus,
      latencyMs: dbLatencyMs,
    },
    addons: {
      active: activeCount,
      total: totalCount,
    },
    system: {
      nodeVersion: process.version,
      heapUsedMb: Math.round((memory.heapUsed / 1024 / 1024) * 100) / 100,
      heapTotalMb: Math.round((memory.heapTotal / 1024 / 1024) * 100) / 100,
    },
  })
})

/**
 * 📚 Genel Muhasebe & Mali Raporlar Rotaları (/accounting/*)
 */
const AccountingController = () => import('../addons/invoicing/controllers/accounting_controller.ts')
const BankStatementController = () => import('../addons/invoicing/controllers/bank_statement_controller.ts')

router
  .group(() => {
    router.get('/', ({ response }) => response.redirect('/invoicing/reports/trial-balance'))
    router.get('/chart-of-accounts', ({ response }) => response.redirect('/invoicing/chart-of-accounts'))
    router.post('/chart-of-accounts', [AccountingController, 'storeAccount'])
    router.get('/journals', ({ request, response }) => {
      const type = request.input('type')
      const q = request.input('q')
      const params = new URLSearchParams()
      if (type) params.set('type', type)
      if (q) params.set('q', q)
      const qs = params.toString()
      return response.redirect(`/invoicing/journals${qs ? `?${qs}` : ''}`)
    })
    router.get('/journals/create', ({ response }) => response.redirect('/invoicing/journals/create'))
    router.post('/journals', [AccountingController, 'storeJournalEntry'])
    router.get('/journals/:id', ({ params, response }) => response.redirect(`/invoicing/journals/${params.id}`))
    router.get('/reports/trial-balance', ({ response }) => response.redirect('/invoicing/reports/trial-balance'))
    router.get('/reports/balance-sheet', ({ response }) => response.redirect('/invoicing/reports/balance-sheet'))
    router.get('/reports/income-statement', ({ response }) => response.redirect('/invoicing/reports/income-statement'))
    router.get('/bank-statements', ({ response }) => response.redirect('/invoicing/bank-statements'))
    router.post('/bank-statements', [BankStatementController, 'store'])
    router.get('/bank-statements/:id/reconcile', ({ params, response }) => response.redirect(`/invoicing/bank-statements/${params.id}/reconcile`))
    router.post('/bank-statements/reconcile-line/:lineId', [BankStatementController, 'processReconcile'])
  })
  .prefix('/accounting')

/**
 * Addon routes — loaded from all active modules
 */
import '../app/core/addons/bindings.ts'
import type { AddonManager } from '../app/core/addons/manager.ts'

const { default: app } = await import('@adonisjs/core/services/app')
const addonManager = (await app.container.make('addon.manager')) as AddonManager
await addonManager.registerRoutes()

