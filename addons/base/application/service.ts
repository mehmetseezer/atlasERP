import { ConflictError } from '@atlas/kernel'
import type { CredentialAccess, HandlerContext } from '@atlas/sdk'
import type { CompanyDto, CompanyInput, RoleDto, UserDto } from '../contracts/index.ts'
import { normalizeEmail, type BaseTables, type CompanyRow, type PermissionCache, type RoleRow, type UserRow } from './ports/identity-store.ts'
import { lastAdmin } from '../domain/errors.ts'

/** Handler'ların paylaştığı bağımlılıklar (composition root'ta bir kez kurulur). */
export interface BaseDeps {
  readonly t: BaseTables
  readonly provider: PermissionCache
  readonly credentials: CredentialAccess
}

export function toCompanyDto(r: CompanyRow): CompanyDto {
  return {
    id: r.id,
    code: r.code,
    legalName: r.legal_name,
    tradeName: r.trade_name,
    taxNumber: r.tax_number,
    taxOffice: r.tax_office,
    mersisNo: r.mersis_no,
    address: r.address,
    phone: r.phone,
    email: r.email,
    currencyCode: r.currency_code,
    countryCode: r.country_code,
    timezone: r.timezone,
    fiscalYearStart: r.fiscal_year_start,
    isActive: r.is_active === 1,
    version: r.version,
  }
}

export async function toUserDto(deps: BaseDeps, r: UserRow): Promise<UserDto> {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    locale: r.locale,
    isActive: r.is_active === 1,
    hasPassword: await deps.credentials.hasPassword(r.id),
    version: r.version,
  }
}

export async function toRoleDto(deps: BaseDeps, r: RoleRow): Promise<RoleDto> {
  return {
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    description: r.description,
    isSystemAdmin: r.is_system_admin === 1,
    permissions: (await deps.t.rolePermissions.find({ role_id: r.id })).map((p) => p.permission).sort(),
    userCount: await deps.t.userRoles.count({ role_id: r.id }),
    version: r.version,
  }
}

export function companyRow(input: CompanyInput, id: string, nowIso: string): CompanyRow {
  return {
    id,
    code: input.code,
    legal_name: input.legalName,
    trade_name: input.tradeName ?? '',
    tax_number: input.taxNumber ?? '',
    tax_office: input.taxOffice ?? '',
    mersis_no: input.mersisNo ?? '',
    address: input.address ?? '',
    phone: input.phone ?? '',
    email: input.email ?? '',
    currency_code: input.currencyCode ?? 'TRY',
    country_code: 'TR',
    timezone: input.timezone ?? 'Europe/Istanbul',
    fiscal_year_start: input.fiscalYearStart ?? 1,
    is_active: 1,
    version: 1,
    created_at: nowIso,
    updated_at: nowIso,
  }
}

export async function insertCompany(deps: BaseDeps, input: CompanyInput, ctx: HandlerContext): Promise<CompanyRow> {
  if (await deps.t.companies.findOne({ code: input.code })) throw new ConflictError(`"${input.code}" kodlu bir şirket zaten var.`)
  const row = companyRow(input, ctx.newId(), ctx.now().toISOString())
  await deps.t.companies.insert(row)
  ctx.audit.resource('company', row.id)
  return row
}

export async function insertUser(
  deps: BaseDeps,
  input: { name: string; email: string; phone?: string },
  ctx: HandlerContext
): Promise<UserRow> {
  const email_normalized = normalizeEmail(input.email)
  if (await deps.t.users.findOne({ email_normalized })) throw new ConflictError('Bu e-posta adresiyle bir kullanıcı zaten var.')
  const nowIso = ctx.now().toISOString()
  const row: UserRow = {
    id: ctx.newId(),
    name: input.name,
    email: input.email.trim(),
    email_normalized,
    phone: input.phone ?? '',
    locale: 'tr',
    timezone: 'Europe/Istanbul',
    is_active: 1,
    version: 1,
    created_at: nowIso,
    updated_at: nowIso,
  }
  await deps.t.users.insert(row)
  ctx.audit.resource('user', row.id)
  return row
}

/** Etkin kullanıcılar içinde sistem yöneticisi rolü olanlar (bütün şirketler). */
export async function activeAdmins(deps: BaseDeps): Promise<Set<string>> {
  const admins = new Set<string>()
  for (const role of await deps.t.roles.find({ is_system_admin: 1 })) {
    for (const link of await deps.t.userRoles.find({ role_id: role.id })) {
      const user = await deps.t.users.findOne({ id: link.user_id, is_active: 1 })
      if (user) admins.add(user.id)
    }
  }
  return admins
}

/** Değişiklik sonrası en az bir etkin yönetici kalmıyorsa reddeder (iş kuralı 1). */
export async function assertAdminRemains(deps: BaseDeps): Promise<void> {
  if ((await activeAdmins(deps)).size === 0) throw lastAdmin()
}

/** İzin önbelleği commit sonrası temizlenir. */
export function invalidateAfterCommit(deps: BaseDeps, ctx: HandlerContext): void {
  ctx.afterCommit(() => deps.provider.invalidate())
}
