import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type User from '../../addons/base/models/user.ts'
import { AuthenticationError, AuthorizationDeniedError } from '../core/security/errors.ts'

/**
 * Restricts access strictly to Platform SuperAdmin accounts (`user.isSuperuser === true`).
 */
export default class PlatformAdminMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = (ctx.auth as any)?.user as User | undefined
    if (!user) {
      throw new AuthenticationError()
    }

    if (!user.isSuperuser || user.status !== 'active') {
      throw new AuthorizationDeniedError(
        'Bu alan yalnızca Platform Yöneticilerine (SuperAdmin) açıktır.'
      )
    }

    return next()
  }
}
