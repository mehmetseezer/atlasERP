/** Destek ayarları (üreten: atlas make:settings). İzin: helpdesk.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Varsayılan öncelik seçenekleri */
export const HelpdeskSettingsDefaultPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type HelpdeskSettingsDefaultPriority = (typeof HelpdeskSettingsDefaultPriorityOptions)[number]['value']

export interface HelpdeskSettingsDto {
  /** Varsayılan öncelik */
  readonly defaultPriority: HelpdeskSettingsDefaultPriority
  /** Çözülen bilet müşteri yanıtıyla açılır (gün) */
  readonly reopenDays: number
  /** Çözülen bilet kendiliğinden kapanır (gün) */
  readonly autoCloseDays: number
  /** Çözülünce müşteriye e-posta gönder */
  readonly notifyResolved: boolean
  /** Çözülünce memnuniyet anketi gönder */
  readonly sendSurvey: boolean
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetHelpdeskSettings = defineQuery<Record<string, never>, HelpdeskSettingsDto>('helpdesk.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateHelpdeskSettings = defineCommand<
  Partial<{ [K in keyof HelpdeskSettingsDto]: NonNullable<HelpdeskSettingsDto[K]> }> & { readonly version: number },
  HelpdeskSettingsDto
>('helpdesk.update-settings.v1')
