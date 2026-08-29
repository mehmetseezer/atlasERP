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
 * Addon routes — loaded from all active modules
 */
import '../app/core/addons/bindings.ts'
import type { AddonManager } from '../app/core/addons/manager.ts'

const { default: app } = await import('@adonisjs/core/services/app')
const addonManager = (await app.container.make('addon.manager')) as AddonManager
await addonManager.registerRoutes()

// Atlas ERP 11 Active Modules Loaded (including Project & Task Management)
