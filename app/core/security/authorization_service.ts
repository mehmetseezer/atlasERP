import type User from '../../../addons/base/models/user.ts'
import type { ExecutionContext } from './context.ts'
import { policyRegistry } from './policy_registry.ts'
import {
  PermissionDeniedError,
  RecordAccessDeniedError,
  UserInactiveError,
} from './errors.ts'
import db from '@adonisjs/lucid/services/db'

export class AuthorizationService {
  private static instance: AuthorizationService

  // In-memory cache for user permissions per company context: key -> Set<permissionCode>
  private permissionCache = new Map<string, Set<string>>()

  static getInstance(): AuthorizationService {
    if (!AuthorizationService.instance) {
      AuthorizationService.instance = new AuthorizationService()
    }
    return AuthorizationService.instance
  }

  /**
   * Clear the permission cache (e.g. after role or permission assignments)
   */
  clearCache(): void {
    this.permissionCache.clear()
  }

  /**
   * Retrieves all active permission codes for a given user in the current company context.
   * Resolves roles assigned to the specific company OR global roles (company_id IS NULL).
   */
  async getUserPermissions(user: User, companyId?: number | null): Promise<Set<string>> {
    const cacheKey = `${user.id}:${companyId ?? 'global'}`
    if (this.permissionCache.has(cacheKey)) {
      return this.permissionCache.get(cacheKey)!
    }

    // Query user roles matching the company context or global (null)
    const userRoleRows = await db
      .from('user_roles')
      .where('user_id', user.id)
      .where((q) => {
        if (companyId) {
          q.where('company_id', companyId).orWhereNull('company_id')
        } else {
          q.whereNull('company_id')
        }
      })
      .select('role_id')

    const roleIds = userRoleRows.map((r) => r.role_id)
    if (roleIds.length === 0) {
      const emptySet = new Set<string>()
      this.permissionCache.set(cacheKey, emptySet)
      return emptySet
    }

    // Query distinct permission codes for these roles
    const permissionRows = await db
      .from('role_permissions')
      .join('permissions', 'role_permissions.permission_id', 'permissions.id')
      .whereIn('role_permissions.role_id', roleIds)
      .select('permissions.code')

    const permissionSet = new Set<string>(permissionRows.map((p) => p.code))
    this.permissionCache.set(cacheKey, permissionSet)
    return permissionSet
  }

  /**
   * Check if a user has permission to perform an action on a resource.
   * Centralizes Superuser bypass and Two-Tier Record Policy evaluation.
   */
  async can(
    user: User,
    permission: string,
    resource?: unknown,
    ctx?: ExecutionContext
  ): Promise<boolean> {
    // 1. Account Status Guard
    if (user.status !== 'active') {
      return false
    }

    // 2. Centralized Superuser Bypass
    if (user.isSuperuser) {
      return true
    }

    const companyId = ctx?.companyId ?? user.defaultCompanyId

    // 3. Permission (RBAC) Check
    const permissions = await this.getUserPermissions(user, companyId)
    if (!permissions.has(permission)) {
      return false
    }

    // 4. Record-Level Policy Evaluation (if resource is provided)
    if (resource !== undefined && resource !== null) {
      const parts = permission.split('.')
      if (parts.length >= 2) {
        const resourceKey = `${parts[0]}.${parts[1]}` // e.g. 'sales.order'
        const action = parts.slice(2).join('.') // e.g. 'read', 'confirm'
        const policy = policyRegistry.get(resourceKey)

        if (policy) {
          switch (action) {
            case 'read':
            case 'view':
              if (policy.canRead) {
                const allowed = await policy.canRead(user, resource, ctx)
                if (!allowed) return false
              }
              break
            case 'create':
              if (policy.canCreate) {
                const allowed = await policy.canCreate(user, resource, ctx)
                if (!allowed) return false
              }
              break
            case 'write':
            case 'update':
              if (policy.canUpdate) {
                const allowed = await policy.canUpdate(user, resource, ctx)
                if (!allowed) return false
              }
              break
            case 'delete':
            case 'unlink':
              if (policy.canDelete) {
                const allowed = await policy.canDelete(user, resource, ctx)
                if (!allowed) return false
              }
              break
            default:
              // Custom domain business action (e.g. 'confirm', 'cancel', 'approve')
              if (policy.canExecute) {
                const allowed = await policy.canExecute(user, action, resource, ctx)
                if (!allowed) return false
              }
              break
          }
        }
      }
    }

    return true
  }

  /**
   * Enforce authorization or throw typed domain errors.
   */
  async authorize(
    user: User,
    permission: string,
    resource?: unknown,
    ctx?: ExecutionContext
  ): Promise<void> {
    if (user.status !== 'active') {
      throw new UserInactiveError()
    }

    if (user.isSuperuser) {
      return
    }

    const companyId = ctx?.companyId ?? user.defaultCompanyId
    const permissions = await this.getUserPermissions(user, companyId)

    if (!permissions.has(permission)) {
      throw new PermissionDeniedError(permission, user.id, companyId)
    }

    // Record Policy check if resource is provided
    if (resource !== undefined && resource !== null) {
      const parts = permission.split('.')
      if (parts.length >= 2) {
        const resourceKey = `${parts[0]}.${parts[1]}`
        const action = parts.slice(2).join('.')
        const policy = policyRegistry.get(resourceKey)

        if (policy) {
          let recordAllowed = true
          switch (action) {
            case 'read':
            case 'view':
              if (policy.canRead) {
                recordAllowed = await policy.canRead(user, resource, ctx)
              }
              break
            case 'create':
              if (policy.canCreate) {
                recordAllowed = await policy.canCreate(user, resource, ctx)
              }
              break
            case 'write':
            case 'update':
              if (policy.canUpdate) {
                recordAllowed = await policy.canUpdate(user, resource, ctx)
              }
              break
            case 'delete':
            case 'unlink':
              if (policy.canDelete) {
                recordAllowed = await policy.canDelete(user, resource, ctx)
              }
              break
            default:
              if (policy.canExecute) {
                recordAllowed = await policy.canExecute(user, action, resource, ctx)
              }
              break
          }

          if (!recordAllowed) {
            const resourceId = (resource as { id?: string | number })?.id ?? 'unknown'
            throw new RecordAccessDeniedError(resourceKey, resourceId, action)
          }
        }
      }
    }
  }

  /**
   * Check if user has ANY of the specified permissions.
   */
  async canAny(user: User, permissions: string[], ctx?: ExecutionContext): Promise<boolean> {
    if (user.status !== 'active') return false
    if (user.isSuperuser) return true

    for (const p of permissions) {
      if (await this.can(user, p, undefined, ctx)) {
        return true
      }
    }
    return false
  }

  /**
   * Check if user has ALL of the specified permissions.
   */
  async canAll(user: User, permissions: string[], ctx?: ExecutionContext): Promise<boolean> {
    if (user.status !== 'active') return false
    if (user.isSuperuser) return true

    for (const p of permissions) {
      if (!(await this.can(user, p, undefined, ctx))) {
        return false
      }
    }
    return true
  }
}

export const authorization = AuthorizationService.getInstance()
