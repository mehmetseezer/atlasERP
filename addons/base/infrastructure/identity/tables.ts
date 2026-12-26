import type { RegisterContext } from '@atlas/sdk'
import type {
  AccessDelegateRow,
  BaseTables,
  CompanyRow,
  RolePermissionRow,
  RoleRow,
  UserCompanyRow,
  UserPermissionRow,
  UserRoleRow,
  UserRow,
} from '../../application/ports/identity-store.ts'

export function baseTables(data: RegisterContext['data']): BaseTables {
  return {
    companies: data.table<CompanyRow>('base_companies'),
    users: data.table<UserRow>('base_users'),
    userCompanies: data.table<UserCompanyRow>('base_user_companies'),
    roles: data.table<RoleRow>('base_roles'),
    rolePermissions: data.table<RolePermissionRow>('base_role_permissions'),
    userRoles: data.table<UserRoleRow>('base_user_roles'),
    userPermissions: data.table<UserPermissionRow>('base_user_permissions'),
    accessDelegates: data.table<AccessDelegateRow>('base_access_delegates'),
  }
}
