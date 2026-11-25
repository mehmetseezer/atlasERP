import type Tenant from '../../addons/base/models/tenant.ts'
import type { ResolvedTenantContext } from '../core/tenancy/types.ts'
import type { ExecutionContext } from '../core/security/context.ts'
import type { ApiKeyContext } from '../core/api/types.ts'

declare module '@adonisjs/core/http' {
  interface HttpContext {
    activeCompanyId?: number | null
    tenant?: Tenant
    tenantContext?: ResolvedTenantContext
    executionContext?: ExecutionContext
    apiKey?: ApiKeyContext
  }
}
