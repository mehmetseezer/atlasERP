/** Filo ayarları (üreten: atlas make:settings). İzin: fleet.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Yakıt kartı ekstre biçimi seçenekleri */
export const FleetSettingsCardColumnsOptions = translated([
  { value: 'auto', label: 'Başlık adından tanı' },
  { value: 'order', label: 'Sabit sıra: plaka, tarih, miktar, tutar, km, istasyon, kart, fiş' },
] as const)
export type FleetSettingsCardColumns = (typeof FleetSettingsCardColumnsOptions)[number]['value']

/** Fatura masraf merkezi kaynağı seçenekleri */
export const FleetSettingsCostCenterOptions = translated([
  { value: 'department', label: 'Aracın departmanı' },
  { value: 'none', label: 'Yazılmasın' },
] as const)
export type FleetSettingsCostCenter = (typeof FleetSettingsCostCenterOptions)[number]['value']

export interface FleetSettingsDto {
  /** Hatırlatma günleri (virgülle) */
  readonly reminderDays: string
  /** Yalnızca tam dolum kabul edilsin */
  readonly requireFullTank: boolean
  /** Anormal tüketim eşiği (ortalamanın % üstü) */
  readonly consumptionTolerance: number
  /** Servis kaç km kala hatırlatılır */
  readonly serviceLeadKm: number
  /** Servis kaç gün kala hatırlatılır */
  readonly serviceLeadDays: number
  /** MTV taksitleri ocak ve temmuzda kendiliğinden açılsın */
  readonly openMtv: boolean
  /** Yakıt kartı ekstre biçimi */
  readonly cardColumns: FleetSettingsCardColumns
  /** Fatura masraf merkezi kaynağı */
  readonly costCenter: FleetSettingsCostCenter
  /** Yakıt ve servis KDV oranı (%) */
  readonly vatRate: number
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetFleetSettings = defineQuery<Record<string, never>, FleetSettingsDto>('fleet.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateFleetSettings = defineCommand<
  Partial<{ [K in keyof FleetSettingsDto]: NonNullable<FleetSettingsDto[K]> }> & { readonly version: number },
  FleetSettingsDto
>('fleet.update-settings.v1')
