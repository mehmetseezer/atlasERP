/** Bakım ayarları (üreten: atlas make:settings). İzin: maintenance.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Sonraki bakım tarihi seçenekleri */
export const MaintenanceSettingsDueBasisOptions = translated([
  { value: 'completion', label: 'Son bakımın bitişinden' },
  { value: 'plan', label: 'Plan tarihinden' },
] as const)
export type MaintenanceSettingsDueBasis = (typeof MaintenanceSettingsDueBasisOptions)[number]['value']

export interface MaintenanceSettingsDto {
  /** Planlı iş emri kaç gün önce açılır */
  readonly leadDays: number
  /** Sonraki bakım tarihi */
  readonly dueBasis: MaintenanceSettingsDueBasis
  /** Tamamlanan iş emri doğrulansın */
  readonly verifyStep: boolean
  /** Varsayılan teknisyen saat maliyeti */
  readonly hourlyCost: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetMaintenanceSettings = defineQuery<Record<string, never>, MaintenanceSettingsDto>('maintenance.get-settings.v1')
/** İzin: maintenance.work-order.read. Tamamlanan iş emri ayrıca doğrulanıyor mu (iş emri ekranı). */
export const HasVerifyStep = defineQuery<Record<string, never>, boolean>('maintenance.has-verify-step.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMaintenanceSettings = defineCommand<
  Partial<{ [K in keyof MaintenanceSettingsDto]: NonNullable<MaintenanceSettingsDto[K]> }> & { readonly version: number },
  MaintenanceSettingsDto
>('maintenance.update-settings.v1')
