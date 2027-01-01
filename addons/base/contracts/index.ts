/**
 * Base modülünün TEK public yüzeyi (PDF 4.3). Diğer modüller yalnızca
 * buradan import eder; sürümlü adlar kırıcı değişiklikte yeni sürüm alır.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface CompanyDto {
  readonly id: string
  readonly code: string
  readonly legalName: string
  readonly tradeName: string
  readonly taxNumber: string
  readonly taxOffice: string
  readonly mersisNo: string
  readonly address: string
  readonly phone: string
  readonly email: string
  readonly currencyCode: string
  readonly countryCode: string
  readonly timezone: string
  readonly fiscalYearStart: number
  /** Çalışılan şirketin logosunun adresi; logo değişince değişir, logo yoksa boştur */
  readonly logoUrl: string
  readonly isActive: boolean
  readonly version: number
}

export interface CompanyInput {
  readonly code: string
  readonly legalName: string
  readonly tradeName?: string
  readonly taxNumber?: string
  readonly taxOffice?: string
  readonly mersisNo?: string
  readonly address?: string
  readonly phone?: string
  readonly email?: string
  readonly currencyCode?: string
  readonly timezone?: string
  readonly fiscalYearStart?: number
}

export interface UserDto {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly phone: string
  readonly locale: string
  readonly isActive: boolean
  readonly hasPassword: boolean
  readonly version: number
}

export interface UserAccessDto {
  readonly companyId: string
  readonly isDefault: boolean
  readonly roleIds: readonly string[]
}

export interface UserDetailDto extends UserDto {
  readonly access: readonly UserAccessDto[]
}

export interface RoleDto {
  readonly id: string
  readonly companyId: string
  readonly name: string
  readonly description: string
  readonly isSystemAdmin: boolean
  /** Bağlı olduğu üst rol; bu rolün kullanıcılarının yöneticisi o rolü taşıyandır. */
  readonly reportsToRoleId: string | null
  readonly permissions: readonly string[]
  readonly userCount: number
  readonly version: number
}

export interface BusinessRoleGapDto {
  readonly roleId: string
  readonly permissions: readonly string[]
}

export interface SetupInput {
  readonly company: CompanyInput
  readonly admin: {
    readonly name: string
    readonly email: string
    readonly password: string
  }
}

export interface SetupResult {
  readonly companyId: string
  readonly userId: string
  readonly roleId: string
}

export const SetupInstallation = defineCommand<SetupInput, SetupResult>('base.setup-installation.v1')
export const CreateCompany = defineCommand<CompanyInput, CompanyDto>('base.create-company.v1')
export const UpdateCompany = defineCommand<
  CompanyInput & { readonly id: string; readonly version: number },
  CompanyDto
>('base.update-company.v1')

export interface CompanyLogoDto {
  readonly name: string
  readonly mime: 'image/png' | 'image/jpeg'
  readonly data: Uint8Array
}
/** İzin: base.company.manage. Çalışılan şirketin logosunu yükler ya da değiştirir (PNG, JPEG). */
export const SetCompanyLogo = defineCommand<{ readonly id: string; readonly name: string; readonly data: Uint8Array }, CompanyDto>('base.set-company-logo.v1')
/** İzin: base.company.manage */
export const RemoveCompanyLogo = defineCommand<{ readonly id: string }, CompanyDto>('base.remove-company-logo.v1')
export const CreateUser = defineCommand<
  {
    readonly name: string
    readonly email: string
    readonly phone?: string
    readonly password?: string
    /** Aktif şirketteki roller; verilirse kullanıcı bu şirkete üye olur. */
    readonly roleIds?: readonly string[]
  },
  UserDto
>('base.create-user.v1')
export const UpdateUser = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly name?: string
    readonly phone?: string
    readonly isActive?: boolean
  },
  UserDto
>('base.update-user.v1')
export const SetUserPassword = defineCommand<
  {
    readonly id: string
    readonly password: string
    readonly mustChange?: boolean
  },
  void
>('base.set-user-password.v1')
/** Kullanıcının aktif şirketteki rollerini (ve üyeliğini) belirler. Boş liste üyeliği kaldırır. */
export const SetUserRoles = defineCommand<
  {
    readonly userId: string
    readonly roleIds: readonly string[]
    readonly isDefault?: boolean
  },
  void
>('base.set-user-roles.v1')
export const CreateRole = defineCommand<
  {
    readonly name: string
    readonly description?: string
    readonly permissions: readonly string[]
    readonly reportsToRoleId?: string
  },
  RoleDto
>('base.create-role.v1')
/** Kurulu modüllerin, şirkette henüz açılmamış hazır iş rollerini açar; açılanların adlarını döner. İzin: base.role.manage */
export const AddBusinessRoles = defineCommand<Record<string, never>, readonly string[]>('base.add-business-roles.v1')
/** Hazır rolde sonradan eksik kalan izinleri role ekler; rolün kendi izinlerine dokunmaz. İzin: base.role.manage */
export const CompleteBusinessRole = defineCommand<{ readonly id: string; readonly version: number }, RoleDto>('base.complete-business-role.v1')
export const UpdateRole = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly name?: string
    readonly description?: string
    readonly permissions?: readonly string[]
    /** Boş metin bağı kaldırır. */
    readonly reportsToRoleId?: string
  },
  RoleDto
>('base.update-role.v1')

export const ListCompanies = defineQuery<{ readonly includeInactive?: boolean }, CompanyDto[]>('base.list-companies.v1')
/** Çalışılan şirketin belgelere basılan logosu; yoksa null. Şirketin bütün kullanıcıları okur. */
export const GetCompanyLogo = defineQuery<Record<string, never>, CompanyLogoDto | null>('base.get-company-logo.v1')
export const GetCompany = defineQuery<{ readonly id?: string }, CompanyDto>('base.get-company.v1')
export const ListUsers = defineQuery<{ readonly includeInactive?: boolean }, UserDto[]>('base.list-users.v1')
/** Rolün bu şirketteki etkin kullanıcıları (onay ve atama için). */
export const ListUsersByRole = defineQuery<{ readonly roleId: string }, UserDto[]>('base.list-users-by-role.v1')

/** Kullanıcının yöneticisi (Modül Kitapçığı base · Sözleşmeler). */
export interface ManagerDto {
  readonly userId: string
  readonly name: string
  readonly email: string
  /** `role`: rol kuralı (kullanıcının rolünün üst rolü). hr kurulunca `hr` eklenecek. */
  readonly source: 'role'
  readonly roleId: string
  readonly roleName: string
  /** Aynı üst rolü taşıyan diğer etkin kullanıcılar (ad sırasıyla). */
  readonly alternates: readonly string[]
}

/**
 * Yönetici: hr kuruluysa hr'den (sonraki aşama), değilse rol kuralından. Kullanıcının bu şirketteki
 * rollerinin üst rolleri ad sırasıyla denenir; o rolü taşıyan ilk etkin kullanıcı (kendisi hariç)
 * yöneticidir. Bulunamazsa null.
 */
export const GetManagerOf = defineQuery<{ readonly userId: string }, ManagerDto | null>('base.get-manager-of.v1')
/** Aktif şirketin etkin kullanıcıları, yalnızca ad (temsilci, sorumlu seçimi için; ek izin istemez). */
export interface ColleagueDto {
  readonly id: string
  readonly name: string
}
export const ListColleagues = defineQuery<Record<string, never>, ColleagueDto[]>('base.list-colleagues.v1')
export const GetUser = defineQuery<{ readonly id: string }, UserDetailDto>('base.get-user.v1')
/** Açılabilecek hazır iş rollerinin adları. İzin: base.role.manage */
export const ListMissingBusinessRoles = defineQuery<Record<string, never>, readonly string[]>('base.list-missing-business-roles.v1')
/** Şirkette açılmış hazır rollerin, şablonda olup kendisinde bulunmayan izinleri. İzin: base.role.manage */
export const ListBusinessRoleGaps = defineQuery<Record<string, never>, readonly BusinessRoleGapDto[]>('base.list-business-role-gaps.v1')
export const ListRoles = defineQuery<Record<string, never>, RoleDto[]>('base.list-roles.v1')
export const GetRole = defineQuery<{ readonly id: string }, RoleDto>('base.get-role.v1')

export * from './events/company-updated.v1.ts'
export * from './events/user-deactivated.v1.ts'
export * from './events/currency-rates-imported.v1.ts'
export * from './master-data.ts'
export * from './finance.ts'
export * from './system.ts'
export * from './access.ts'
export * from './approval.ts'
export * from './events/approval.v1.ts'
export * from './custom-fields.ts'
