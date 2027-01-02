/** Nakliye ayarları (üreten: atlas make:settings). İzin: logistics.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface LogisticsSettingsDto {
  /** Süresi dolmuş belgeyle sefer yola çıkamasın */
  readonly blockExpired: boolean
  /** Taşıma KDV oranı (%) */
  readonly vatRate: number
  /** Nakliye tevkifat kodu */
  readonly withholdingCode: string
  /** Kendi aracımızla taşımada satış faturasına tevkifat yazılsın */
  readonly withholdSale: boolean
  /** Nakliyeci faturasına tevkifat yazılsın */
  readonly withholdPurchase: boolean
  /** Google Maps Embed API anahtarı; sefer ekranındaki haritada sayfaya yazılır, gizli değildir */
  readonly mapKey: string
  /** Depomuzda bekleyen paletin günlük ücreti (KDV hariç TL); 0 ise hesaplanmaz */
  readonly storagePrice: string
  /** Ücretsiz gün */
  readonly storageFreeDays: number
  /** İmzalı irsaliyesi dönmeyen iş müşteriye faturalanmasın */
  readonly requirePod: boolean
  /** Taşıma talimatının altına basılan şartlar */
  readonly instructionTerms: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetLogisticsSettings = defineQuery<Record<string, never>, LogisticsSettingsDto>('logistics.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLogisticsSettings = defineCommand<
  Partial<{ [K in keyof LogisticsSettingsDto]: NonNullable<LogisticsSettingsDto[K]> }> & { readonly version: number },
  LogisticsSettingsDto
>('logistics.update-settings.v1')
