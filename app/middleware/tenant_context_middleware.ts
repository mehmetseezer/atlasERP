import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { tenantResolver } from '../core/tenancy/tenant_resolver.ts'
import { tenantManager } from '../core/tenancy/tenant_manager.ts'
import {
  TenantSuspendedError,
  TenantTrialExpiredError,
} from '../core/tenancy/errors.ts'

export default class TenantContextMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const { request, response } = ctx

    // Skip static assets and internal health checks
    const path = request.url()
    if (path.startsWith('/assets') || path === '/health') {
      return next()
    }

    const resolved = await tenantResolver.resolve(ctx)

    if (resolved?.tenant) {
      const tenant = resolved.tenant

      // Check account suspension status
      if (tenant.status === 'suspended') {
        if (request.header('accept')?.includes('application/json')) {
          return response.status(403).json({
            error: 'TENANT_SUSPENDED',
            tenant: tenant.slug,
            message: `'${tenant.name}' hesabı askıya alınmıştır.`,
          })
        }
        throw new TenantSuspendedError(tenant.name)
      }

      // Check trial expiration
      if (tenant.status === 'trial' && tenant.isTrialExpired) {
        if (request.header('accept')?.includes('application/json')) {
          return response.status(402).json({
            error: 'TRIAL_EXPIRED',
            tenant: tenant.slug,
            message: `'${tenant.name}' hesabınızın deneme süresi sona ermiştir.`,
          })
        }
        throw new TenantTrialExpiredError(tenant.name)
      }

      // Attach tenant to HttpContext
      ;(ctx as any).tenant = tenant
      ;(ctx as any).tenantContext = resolved

      // Set runtime active tenant & sync license plan
      tenantManager.setCurrentTenant(tenant)
    }

    try {
      return await next()
    } finally {
      // Clean up request-scoped tenant state to prevent memory leaks
      tenantManager.setCurrentTenant(null)
    }
  }
}

