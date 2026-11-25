import type { HttpContext } from '@adonisjs/core/http'
import type User from '../../../addons/base/models/user.ts'
import { authorization } from './authorization_service.ts'
import type { ExecutionContext } from './context.ts'
import { AuthenticationError, PermissionDeniedError, UserInactiveError } from './errors.ts'

/**
 * Build a standardized ExecutionContext from an AdonisJS HttpContext.
 */
export function buildExecutionContext(ctx: HttpContext): ExecutionContext {
  const user = (ctx.auth as any)?.user as User | undefined
  const activeCompanyId =
    (ctx as any).activeCompanyId !== undefined
      ? ((ctx as any).activeCompanyId as number | null)
      : (user?.defaultCompanyId ?? null)

  return {
    userId: user?.id,
    companyId: activeCompanyId,
    isBackgroundJob: false,
    isSystemOperation: false,
    metadata: {
      method: ctx.request.method(),
      url: ctx.request.url(),
    },
  }
}

/**
 * Enforce RBAC (and optional record-level policy) on an HTTP request.
 * Accepts either a single permission code or an array of equivalent permission codes (OR logic).
 */
export async function authorizeHttp(
  ctx: HttpContext,
  permission: string | string[],
  resource?: unknown
): Promise<ExecutionContext> {
  const user = (ctx.auth as any)?.user as User | undefined
  if (!user) {
    throw new AuthenticationError()
  }

  if (user.status !== 'active') {
    throw new UserInactiveError()
  }

  const execCtx = buildExecutionContext(ctx)

  if (user.isSuperuser) {
    return execCtx
  }

  if (typeof permission === 'string') {
    await authorization.authorize(user, permission, resource, execCtx)
    return execCtx
  }

  // OR-list of compatible permission codes (e.g. ['sales.order.read', 'sales.order.view'])
  for (const code of permission) {
    if (await authorization.can(user, code, resource, execCtx)) {
      return execCtx
    }
  }

  throw new PermissionDeniedError(permission.join(' | '), user.id, execCtx.companyId)
}
