/** CRM ayarları (üreten: atlas make:settings). İzin: crm.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface CrmSettingsDto {
  /** Sıcak aday puanı */
  readonly hotLeadScore: number
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetCrmSettings = defineQuery<Record<string, never>, CrmSettingsDto>('crm.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCrmSettings = defineCommand<
  Partial<{ [K in keyof CrmSettingsDto]: NonNullable<CrmSettingsDto[K]> }> & { readonly version: number },
  CrmSettingsDto
>('crm.update-settings.v1')
