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
    // 📊 Muhasebe Ana Yönlendirme (Mizan)
    router.get('/', ({ response }) => response.redirect('/accounting/reports/trial-balance'))

    // 📜 Tekdüzen Hesap Planı (Chart of Accounts)
    router.get('/chart-of-accounts', [AccountingController, 'chartOfAccounts']).as('top.accounting.chart')
    router.post('/chart-of-accounts', [AccountingController, 'storeAccount']).as('top.accounting.chart.store')

    // 📑 Yevmiye Defteri (Journal Entries)
    router.get('/journals', [AccountingController, 'journalEntries']).as('top.accounting.journals.index')
    router.get('/journals/create', [AccountingController, 'createJournalEntry']).as('top.accounting.journals.create')
    router.post('/journals', [AccountingController, 'storeJournalEntry']).as('top.accounting.journals.store')
    router.get('/journals/:id', [AccountingController, 'showJournalEntry']).as('top.accounting.journals.show')

    // 📈 Mali Raporlar (Mizan, Bilanço, Gelir Tablosu)
    router.get('/reports/trial-balance', [AccountingController, 'trialBalance']).as('top.accounting.reports.trial_balance')
    router.get('/reports/balance-sheet', [AccountingController, 'balanceSheet']).as('top.accounting.reports.balance_sheet')
    router.get('/reports/income-statement', [AccountingController, 'incomeStatement']).as('top.accounting.reports.income_statement')

    // 🏦 Banka Ekstreleri & Otomatik Mutabakat
    router.get('/bank-statements', [BankStatementController, 'index']).as('top.accounting.bank_statements.index')
    router.post('/bank-statements', [BankStatementController, 'store']).as('top.accounting.bank_statements.store')
    router.get('/bank-statements/:id/reconcile', [BankStatementController, 'reconcile']).as('top.accounting.bank_statements.reconcile')
    router.post('/bank-statements/reconcile-line/:lineId', [BankStatementController, 'processReconcile']).as('top.accounting.bank_statements.process_line')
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

