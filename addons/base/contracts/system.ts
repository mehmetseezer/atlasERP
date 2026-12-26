/**
 * Kurulum sözleşmeleri (Base, "Kurulum" ekranları): numara serileri, şirket ayarları, kurulu
 * modüller ve denetim kaydı. Diğer modüller şirket ayarlarını yalnızca `GetCompanySettings` ile okur.
 */
import { defineCommand, defineQuery, type SequenceReset } from '@atlas/sdk'

export interface SequenceDto {
  readonly code: string
  readonly owner: string
  readonly label: string
  readonly defaultPattern: string
  readonly defaultReset: SequenceReset
  readonly pattern: string
  readonly reset: SequenceReset
  readonly overridden: boolean
  readonly pending: { readonly pattern: string; readonly reset: SequenceReset; readonly from: string } | null
  readonly lastValue: number
  /** Kesin numara değildir. */
  readonly preview: string
}

export type SettingType = 'text' | 'integer' | 'boolean' | 'select'

export interface SettingDto {
  readonly key: string
  readonly group: string
  readonly label: string
  readonly hint: string
  readonly type: SettingType
  /** Metin olarak; boolean 'true'/'false'. */
  readonly value: string
  readonly defaultValue: string
  readonly isDefault: boolean
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  readonly min?: number
  readonly max?: number
}

export interface ModuleInfoDto {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly trust: string
  readonly state: string
  readonly installState: string
  readonly installedAt: string | null
  readonly failure: string | null
  readonly dependencies: readonly string[]
  /** Kayıtlı durum; `installState`ten farklıysa değişiklik yeniden başlatmayı bekler. */
  readonly nextState: string
  /** Zorunlu modül kapatılamaz. */
  readonly locked: boolean
  /** Açılınca birlikte açılacak modüller. */
  readonly opensWith: readonly string[]
  /** Kapatılınca birlikte kapanacak modüller. */
  readonly closesWith: readonly string[]
}

export interface RestartStatusDto {
  /** Çalışan sürecin açılış anı. */
  readonly startedAt: string
  /** Yanlışsa sunucu elle yeniden başlatılır. */
  readonly available: boolean
}

export interface AuditEntryDto {
  readonly seq: number
  readonly occurredAt: string
  readonly actorId: string | null
  readonly actorName: string
  readonly authMethod: string | null
  readonly action: string
  readonly module: string
  readonly resourceType: string | null
  readonly resourceId: string | null
  readonly outcome: 'success' | 'denied' | 'failed'
  readonly reason: string | null
  readonly ip: string | null
  readonly changes: ReadonlyArray<{ readonly field: string; readonly before: string; readonly after: string }>
}

export interface AuditSearchInput {
  readonly actorId?: string
  readonly module?: string
  readonly resourceType?: string
  readonly resourceId?: string
  readonly outcome?: 'success' | 'denied' | 'failed'
  readonly from?: string
  readonly to?: string
  readonly page?: number
}

export const ListSequences = defineQuery<Record<string, never>, SequenceDto[]>('base.list-sequences.v1')
/** Numara önizlemesi (kesin numara değildir). */
export const NextSequencePreview = defineQuery<{ readonly documentType: string }, { readonly preview: string }>(
  'base.next-sequence-preview.v1'
)
export const ChangeSequenceTemplate = defineCommand<
  { readonly code: string; readonly pattern: string; readonly reset: SequenceReset },
  { readonly appliesFrom: string | null }
>('base.change-sequence-template.v1')

export const GetCompanySettings = defineQuery<Record<string, never>, SettingDto[]>('base.get-company-settings.v1')
export const UpdateCompanySettings = defineCommand<{ readonly values: Readonly<Record<string, string>> }, SettingDto[]>(
  'base.update-company-settings.v1'
)

export const ListModules = defineQuery<Record<string, never>, ModuleInfoDto[]>('base.list-modules.v1')
/** Modülü bağımlılıklarıyla açar ya da bağlı modüllerle kapatır; değişen modülleri döner. İzin: base.module.manage */
export const SetModuleEnabled = defineCommand<
  { readonly id: string; readonly enabled: boolean },
  { readonly changed: readonly string[] }
>('base.set-module-enabled.v1')
export const GetRestartStatus = defineQuery<Record<string, never>, RestartStatusDto>('base.get-restart-status.v1')
/** Bekleyen modül değişikliklerini uygulamak için sunucuyu yeniden başlatır. */
export const RestartApplication = defineCommand<Record<string, never>, void>('base.restart-application.v1')
export const SearchAuditLog = defineQuery<
  AuditSearchInput,
  { readonly entries: AuditEntryDto[]; readonly page: number; readonly hasMore: boolean }
>('base.search-audit-log.v1')
