import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { authorizeHttp } from '../core/security/http_guard.ts'

/**
 * Route-level RBAC enforcement middleware.
 * Usage: router.post('/:id/confirm', ...).use(middleware.permission('sales.order.confirm'))
 */
export default class PermissionMiddleware {
  async handle(ctx: HttpContext, next: NextFn, requiredPermission: string | string[]) {
    const execCtx = await authorizeHttp(ctx, requiredPermission)
    ;(ctx as any).executionContext = execCtx
    return next()
  }
}
