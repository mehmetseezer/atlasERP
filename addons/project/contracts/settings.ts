/** Proje ayarları (üreten: atlas make:settings). İzin: project.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Zaman kaydı birimi seçenekleri */
export const ProjectSettingsTimeUnitOptions = [
  { value: '15', label: '15 dakika' },
  { value: '30', label: '30 dakika' },
  { value: '60', label: '1 saat' },
] as const
export type ProjectSettingsTimeUnit = (typeof ProjectSettingsTimeUnitOptions)[number]['value']

export interface ProjectSettingsDto {
  /** Zaman kaydı birimi */
  readonly timeUnit: ProjectSettingsTimeUnit
  /** Kişi başına günlük üst sınır (saat) */
  readonly dailyLimit: string
  /** Zaman kaydı onay ister */
  readonly requireApproval: boolean
  /** Bütçe uyarısı (yüzde) */
  readonly budgetAlert: number
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetProjectSettings = defineQuery<Record<string, never>, ProjectSettingsDto>('project.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateProjectSettings = defineCommand<
  Partial<{ [K in keyof ProjectSettingsDto]: NonNullable<ProjectSettingsDto[K]> }> & { readonly version: number },
  ProjectSettingsDto
>('project.update-settings.v1')
