/**
 * Base Addon — Route Definitions
 *
 * Root-level routes for dashboard and application management.
 * These routes have no URL prefix (routePrefix: "").
 */

import router from '@adonisjs/core/services/router'

const DashboardController = () => import('./controllers/dashboard_controller.ts')
const AppsController = () => import('./controllers/apps_controller.ts')

export default function () {
  router.get('/', [DashboardController, 'index']).as('dashboard')
  router.get('/apps', [AppsController, 'index']).as('apps')
}
