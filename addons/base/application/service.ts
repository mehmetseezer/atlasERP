import { AuthorizationError, ConflictError, NotFoundError, __ } from '@atlas/kernel'
import type { CredentialAccess, HandlerContext } from '@atlas/sdk'
import type { CompanyDto, CompanyInput, RoleDto, UserDto } from '../contracts/index.ts'
import {
  normalizeEmail,
  type BaseTables,
  type CompanyRow,
  type PermissionCache,
  type RoleRow,
  type UserRow,
} from './ports/identity-store.ts'
import { lastAdmin } from '../domain/errors.ts'
import { ROLE_TEMPLATES } from '../domain/role-templates.ts'

/** Handler'ların paylaştığı bağımlılıklar (composition root'ta bir kez kurulur). */
export interface BaseDeps {
  readonly t: BaseTables
  readonly provider: PermissionCache
  readonly credentials: CredentialAccess
  /** Şirket oluşturulduğu transaction içinde çağrılır (varsayılan vergi ve koşullar). */
  readonly companyCreated?: (companyId: string, ctx: HandlerContext) => Promise<void>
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
    logoUrl: r.logo_file_id ? `/base/company-logo?v=${r.logo_file_id}` : '',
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
    reportsToRoleId: r.reports_to_role_id ?? null,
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
    logo_file_id: '',
    is_active: 1,
    version: 1,
    created_at: nowIso,
    updated_at: nowIso,
  }
}

export async function insertCompany(deps: BaseDeps, input: CompanyInput, ctx: HandlerContext): Promise<CompanyRow> {
  if (await deps.t.companies.findOne({ code: input.code }))
    throw new ConflictError(__('"{code}" kodlu bir şirket zaten var.', { code: input.code }))
  const row = companyRow(input, ctx.newId(), ctx.now().toISOString())
  await deps.t.companies.insert(row)
  await seedRoleTemplates(deps, row.id, ctx)
  await deps.companyCreated?.(row.id, ctx)
  ctx.audit.resource('company', row.id)
  return row
}

/** Şablon rolleri şirkete yükler (sistem yöneticisi rolü kurulumda ayrıca açılır). */
export async function seedRoleTemplates(deps: BaseDeps, companyId: string, ctx: HandlerContext): Promise<void> {
  const nowIso = ctx.now().toISOString()
  for (const template of ROLE_TEMPLATES) {
    const id = ctx.newId()
    await deps.t.roles.insert({
      id,
      company_id: companyId,
      name: template.name,
      description: template.description,
      template_key: template.key,
      is_system_admin: 0,
      reports_to_role_id: null,
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
    })
    for (const permission of template.permissions) await deps.t.rolePermissions.insert({ role_id: id, permission })
  }
}

export async function insertUser(
  deps: BaseDeps,
  input: { name: string; email: string; phone?: string },
  ctx: HandlerContext
): Promise<UserRow> {
  const email_normalized = normalizeEmail(input.email)
  if (await deps.t.users.findOne({ email_normalized }))
    throw new ConflictError(__('Bu e-posta adresiyle bir kullanıcı zaten var.'))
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
      const user = await deps.t.users.findOne({
        id: link.user_id,
        is_active: 1,
      })
      if (user) admins.add(user.id)
    }
  }
  return admins
}

/** Değişiklik sonrası en az bir etkin yönetici kalmıyorsa reddeder (iş kuralı 1). */
export async function assertAdminRemains(deps: BaseDeps): Promise<void> {
  if ((await activeAdmins(deps)).size === 0) throw lastAdmin()
}

/**
 * Çağıran, aktif şirkette sistem yöneticisi mi? Sistem kimliği (CLI, işler) her zaman sayılır.
 * Kullanıcılar kurulum genelinde tek kayıttır; şirket yöneticisi başka şirketin
 * kullanıcısını değiştiremez (PDF 8.6: platform ve şirket yönetimi ayrı).
 */
export async function callerIsAdmin(
  deps: BaseDeps,
  ctx: Pick<HandlerContext, 'principal' | 'companyId'>
): Promise<boolean> {
  const p = ctx.principal
  if (!p) return false
  if (p.kind === 'system') return true
  if (!p.userId || !ctx.companyId) return false
  return (await deps.provider.permissionsOf(p.userId, ctx.companyId)).includes('*')
}

export async function isSystemAdminUser(deps: BaseDeps, userId: string): Promise<boolean> {
  for (const link of await deps.t.userRoles.find({ user_id: userId })) {
    if (await deps.t.roles.findOne({ id: link.role_id, is_system_admin: 1 })) return true
  }
  return false
}

/** Aktif şirketin üyesi mi? */
export async function isMemberHere(deps: BaseDeps, userId: string, companyId: string | undefined): Promise<boolean> {
  return (
    !!companyId &&
    (await deps.t.userCompanies.findOne({
      user_id: userId,
      company_id: companyId,
    })) !== undefined
  )
}

/**
 * Kullanıcı yönetimi kapsamı: yönetici olmayan, yalnızca aktif şirketin üyesi olan
 * ve sistem yöneticisi olmayan kullanıcıları değiştirebilir. Başka şirketin
 * kullanıcısı "bulunamadı" görünür (varlığı sızmasın).
 */
export async function assertCanManageUser(
  deps: BaseDeps,
  ctx: Pick<HandlerContext, 'principal' | 'companyId'>,
  userId: string,
  options: { requireMembership?: boolean } = {}
): Promise<void> {
  if (await callerIsAdmin(deps, ctx)) return
  if ((options.requireMembership ?? true) && !(await isMemberHere(deps, userId, ctx.companyId))) {
    throw new NotFoundError(__('Kullanıcı bulunamadı.'), {
      details: { id: userId },
    })
  }
  if (await isSystemAdminUser(deps, userId)) {
    throw new AuthorizationError(__('Sistem yöneticisi hesabını yalnızca bir sistem yöneticisi değiştirebilir.'))
  }
}

/** İzin önbelleği commit sonrası temizlenir. */
export function invalidateAfterCommit(deps: BaseDeps, ctx: HandlerContext): void {
  ctx.afterCommit(() => deps.provider.invalidate())
}
