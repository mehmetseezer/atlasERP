/** Proje ayarları (üreten: atlas make:settings). İzin: project.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Zaman kaydı birimi seçenekleri */
export const ProjectSettingsTimeUnitOptions = translated([
  { value: '15', label: '15 dakika' },
  { value: '30', label: '30 dakika' },
  { value: '60', label: '1 saat' },
] as const)
export type ProjectSettingsTimeUnit = (typeof ProjectSettingsTimeUnitOptions)[number]['value']

/** Öncül görev bitmeden ardılı başlatılırsa seçenekleri */
export const ProjectSettingsLinkRuleOptions = translated([
  { value: 'block', label: 'Engelle' },
  { value: 'warn', label: 'Haber ver, engelleme' },
] as const)
export type ProjectSettingsLinkRule = (typeof ProjectSettingsLinkRuleOptions)[number]['value']

export interface ProjectSettingsDto {
  /** Zaman kaydı birimi */
  readonly timeUnit: ProjectSettingsTimeUnit
  /** Kişi başına günlük üst sınır (saat) */
  readonly dailyLimit: string
  /** Zaman kaydı onay ister */
  readonly requireApproval: boolean
  /** Bütçe uyarısı (yüzde) */
  readonly budgetAlert: number
  /** Öncül görev bitmeden ardılı başlatılırsa */
  readonly linkRule: ProjectSettingsLinkRule
  /** Kişi başına haftalık çalışma (saat) */
  readonly weeklyHours: number
  /** Hizmet satırı olan satış siparişinden proje aç */
  readonly projectFromOrder: boolean
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetProjectSettings = defineQuery<Record<string, never>, ProjectSettingsDto>('project.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateProjectSettings = defineCommand<
  Partial<{ [K in keyof ProjectSettingsDto]: NonNullable<ProjectSettingsDto[K]> }> & { readonly version: number },
  ProjectSettingsDto
>('project.update-settings.v1')
