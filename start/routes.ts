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
router
  .get('/health', async ({ response }) => {
    const startTime = Date.now()
    let dbStatus = 'healthy'
    let dbLatencyMs = 0

    try {
      const { default: db } = await import('@adonisjs/lucid/services/db')
      const t0 = Date.now()
      await db.rawQuery('SELECT 1')
      dbLatencyMs = Date.now() - t0
    } catch {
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
  .as('system.health')

/**
 * External API Gateway v1 endpoints (Bearer API Key authenticated)
 */
router
  .group(() => {
    router
      .get('/health', ({ response }) => {
        return response.json({ status: 'ok', version: 'v1', timestamp: new Date().toISOString() })
      })
      .as('api.v1.health')

    router
      .get('/me', ({ apiKey, tenant, response }) => {
        return response.json({
          apiKey: {
            prefix: apiKey?.keyPrefix,
            scopes: apiKey?.scopes ?? [],
            rateLimitPerMinute: apiKey?.rateLimitPerMinute,
          },
          tenant: tenant
            ? { id: tenant.id, name: tenant.name, slug: tenant.slug, plan: tenant.plan }
            : null,
        })
      })
      .as('api.v1.me')
      .use(middleware.apiAuth())
  })
  .prefix('/api/v1')

/**
 * 🔌 Addon routes — dynamically loaded from all active modules via AddonManager
 */
import '../app/core/addons/bindings.ts'
import type { AddonManager } from '../app/core/addons/manager.ts'

const { default: app } = await import('@adonisjs/core/services/app')
const addonManager = (await app.container.make('addon.manager')) as AddonManager
await addonManager.registerRoutes()
