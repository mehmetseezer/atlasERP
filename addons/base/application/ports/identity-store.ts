import type { ScopedTable } from '@atlas/sdk'

/**
 * Base'in kendi tablolarına erişim portu. Uygulaması infrastructure/identity
 * altında (ScopedTable); application katmanı yalnızca bu tipleri bilir.
 */
export type CompanyRow = {
  id: string
  code: string
  legal_name: string
  trade_name: string
  tax_number: string
  tax_office: string
  mersis_no: string
  address: string
  phone: string
  email: string
  currency_code: string
  country_code: string
  timezone: string
  fiscal_year_start: number
  /** Logo dosyası; yoksa boş */
  logo_file_id: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type UserRow = {
  id: string
  name: string
  email: string
  email_normalized: string
  phone: string
  locale: string
  timezone: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type UserCompanyRow = {
  user_id: string
  company_id: string
  is_default: number
}

export type RoleRow = {
  id: string
  company_id: string
  name: string
  description: string
  template_key: string
  is_system_admin: number
  /** Bağlı olduğu üst rol (GetManagerOf rol kuralı). */
  reports_to_role_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type RolePermissionRow = { role_id: string; permission: string }
export type UserRoleRow = {
  user_id: string
  company_id: string
  role_id: string
}

/** Kişiye verilen (`allow`) ya da kişiden alınan (`deny`) izin. */
export type UserPermissionRow = { user_id: string; company_id: string; permission: string; effect: string }
/** Kullanıcının yetkilerini dağıtabildiği modül (`*` hepsi). */
export type AccessDelegateRow = { user_id: string; company_id: string; module: string }

export interface BaseTables {
  readonly companies: ScopedTable<CompanyRow>
  readonly users: ScopedTable<UserRow>
  readonly userCompanies: ScopedTable<UserCompanyRow>
  readonly roles: ScopedTable<RoleRow>
  readonly rolePermissions: ScopedTable<RolePermissionRow>
  readonly userRoles: ScopedTable<UserRoleRow>
  readonly userPermissions: ScopedTable<UserPermissionRow>
  readonly accessDelegates: ScopedTable<AccessDelegateRow>
}

/** Kimlik sağlayıcının handler'lara açılan yüzü: izin önbelleği ve izin sorgusu. */
export interface PermissionCache {
  invalidate(): void
  permissionsOf(userId: string, companyId: string): Promise<readonly string[]>
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase()
