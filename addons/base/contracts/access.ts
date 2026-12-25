/** Kullanıcı bazlı yetki sözleşmeleri (Base, "Yetki yönetimi"; ADR-0034). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type AccessLevelDto = 'none' | 'read' | 'partial' | 'full'

export interface AccessSummaryDto {
  readonly userId: string
  readonly name: string
  readonly email: string
  readonly isActive: boolean
  readonly isSystemAdmin: boolean
  readonly roles: readonly string[]
  readonly modules: ReadonlyArray<{ readonly id: string; readonly name: string; readonly level: AccessLevelDto }>
  /** Rolden farklı olan izin sayısı. */
  readonly overrides: number
  /** Yetkilerini dağıtabildiği modüller; `*` hepsi. */
  readonly delegated: readonly string[]
}

export interface AccessPermissionDto {
  readonly name: string
  readonly label: string
  /** İznin kaynağı: `<modül>.<kaynak>`; ekranda birlikte gruplanır. */
  readonly resource: string
  readonly viewing: boolean
  readonly granted: boolean
  readonly fromRole: boolean
  /** İzni veren roller. */
  readonly roles: readonly string[]
  readonly editable: boolean
}

export interface AccessDetailDto {
  readonly userId: string
  readonly name: string
  readonly email: string
  readonly isActive: boolean
  readonly isSystemAdmin: boolean
  readonly roles: readonly string[]
  /** Düzenlenemiyorsa nedeni. */
  readonly locked: 'admin' | 'self' | null
  /** Çağıran, bu kullanıcıya yetki dağıtma hakkı verebilir mi? */
  readonly canDelegate: boolean
  readonly delegated: readonly string[]
  /** Kaydederken geri gönderilir; arada yetki değiştiyse kayıt reddedilir. */
  readonly fingerprint: string
  readonly modules: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly editable: boolean
    readonly level: AccessLevelDto
    readonly permissions: readonly AccessPermissionDto[]
  }>
}

/** Şirketin kullanıcıları ve modül bazında yetki düzeyleri. */
export const ListUserAccess = defineQuery<Record<string, never>, AccessSummaryDto[]>('base.list-user-access.v1')
export const GetUserAccess = defineQuery<{ readonly userId: string }, AccessDetailDto>('base.get-user-access.v1')
/** Verilen modüllerde kullanıcının sahip olacağı izinlerin tamamı; diğer modüllere dokunmaz. */
export const SetUserAccess = defineCommand<
  {
    readonly userId: string
    readonly fingerprint: string
    readonly modules: readonly string[]
    readonly permissions: readonly string[]
  },
  void
>('base.set-user-access.v1')
/** Kullanıcının yetkilerini dağıtabileceği modüller (`*` hepsi). Yalnızca sistem yöneticisi. */
export const SetAccessDelegation = defineCommand<{ readonly userId: string; readonly modules: readonly string[] }, void>(
  'base.set-access-delegation.v1'
)
