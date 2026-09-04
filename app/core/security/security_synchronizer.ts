import Permission from '../../../addons/base/models/permission.ts'
import Role from '../../../addons/base/models/role.ts'
import RolePermission from '../../../addons/base/models/role_permission.ts'
import { authorization } from './authorization_service.ts'

export interface SecurityPermissionDecl {
  code: string
  name: string
  addon?: string
  category?: string
  description?: string
}

export interface SecurityRoleDecl {
  code: string
  name: string
  addon?: string
  description?: string
  isSystem?: boolean
  permissions: string[] // List of permission codes
}

export class SecuritySynchronizer {
  /**
   * Synchronize an array of permissions into the database idempotently.
   */
  async syncPermissions(addonSlug: string, items: SecurityPermissionDecl[]): Promise<void> {
    for (const item of items) {
      if (!Permission.validateCode(item.code)) {
        throw new Error(
          `Geçersiz izin kodu formatı: '${item.code}'. Beklenen format: <addon>.<resource>.<action>`
        )
      }

      await Permission.updateOrCreate(
        { code: item.code },
        {
          name: item.name,
          addon: item.addon || addonSlug,
          category: item.category || addonSlug.toUpperCase(),
          description: item.description || null,
        }
      )
    }
  }

  /**
   * Synchronize an array of roles and their permission links into the database idempotently.
   */
  async syncRoles(addonSlug: string, roles: SecurityRoleDecl[]): Promise<void> {
    for (const roleDecl of roles) {
      const role = await Role.updateOrCreate(
        { code: roleDecl.code },
        {
          name: roleDecl.name,
          addon: roleDecl.addon || addonSlug,
          description: roleDecl.description || null,
          isSystem: roleDecl.isSystem ?? true,
        }
      )

      // Link declared permissions
      for (const permCode of roleDecl.permissions) {
        const perm = await Permission.findBy('code', permCode)
        if (perm) {
          await RolePermission.firstOrCreate(
            { roleId: role.id, permissionId: perm.id },
            { roleId: role.id, permissionId: perm.id }
          )
        }
      }
    }

    // Invalidate authorization cache after security sync
    authorization.clearCache()
  }
}

export const securitySynchronizer = new SecuritySynchronizer()
