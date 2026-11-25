import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const PlatformAdminController = () => import('./controllers/platform_admin_controller.ts')

export default function platformAdminRoutes() {
  router
    .group(() => {
      router.get('/', [PlatformAdminController, 'index']).as('platform_admin.index')
      router.post('/tenants', [PlatformAdminController, 'store']).as('platform_admin.tenants.store')
      router
        .post('/tenants/:id/plan', [PlatformAdminController, 'updatePlan'])
        .as('platform_admin.tenants.plan')
        .where('id', router.matchers.number())
      router
        .post('/tenants/:id/suspend', [PlatformAdminController, 'suspend'])
        .as('platform_admin.tenants.suspend')
        .where('id', router.matchers.number())
      router
        .post('/tenants/:id/activate', [PlatformAdminController, 'activate'])
        .as('platform_admin.tenants.activate')
        .where('id', router.matchers.number())
    })
    .use(middleware.platformAdmin())
}
