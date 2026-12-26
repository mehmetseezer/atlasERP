/** Sabit kıymet ayarları (üreten: atlas make:settings). İzin: assets.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface AssetsSettingsDto {
  /** Azalan bakiyeler üst oranı (%) */
  readonly decliningMaxRate: string
  /** Doğrudan gider yazma sınırı (TL) */
  readonly directExpenseLimit: string
  /** Yeni kartlarda kıst amortisman uygula */
  readonly prorataAll: boolean
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetAssetsSettings = defineQuery<Record<string, never>, AssetsSettingsDto>('assets.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAssetsSettings = defineCommand<
  Partial<{ [K in keyof AssetsSettingsDto]: NonNullable<AssetsSettingsDto[K]> }> & { readonly version: number },
  AssetsSettingsDto
>('assets.update-settings.v1')
