/** Kalite ayarları (üreten: atlas make:settings). İzin: quality.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Yeni planda örnekleme seçenekleri */
export const QualitySettingsDefaultSamplingOptions = translated([
  { value: 'all', label: 'Tamamı' },
  { value: 'fixed', label: 'Sabit adet' },
  { value: 'percent', label: 'Yüzde' },
  { value: 'aql', label: 'AQL tablosu' },
] as const)
export type QualitySettingsDefaultSampling = (typeof QualitySettingsDefaultSamplingOptions)[number]['value']

export interface QualitySettingsDto {
  /** Kritik özellikte tek uygunsuzluk partinin tamamını reddeder */
  readonly criticalRejectsAll: boolean
  /** Yeni planda örnekleme */
  readonly defaultSampling: QualitySettingsDefaultSampling
  /** Yeni çıkış planı sevkiyatı bekletir */
  readonly blockShipment: boolean
  /** DÖF etkinlik kontrolü kaç gün sonra */
  readonly verifyDays: number
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetQualitySettings = defineQuery<Record<string, never>, QualitySettingsDto>('quality.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateQualitySettings = defineCommand<
  Partial<{ [K in keyof QualitySettingsDto]: NonNullable<QualitySettingsDto[K]> }> & { readonly version: number },
  QualitySettingsDto
>('quality.update-settings.v1')
