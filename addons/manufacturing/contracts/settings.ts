/** Üretim ayarları (üreten: atlas make:settings). İzin: manufacturing.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Malzeme tüketimi seçenekleri */
export const ManufacturingSettingsConsumptionOptions = translated([
  { value: 'backflush', label: 'Reçeteye göre otomatik' },
  { value: 'manual', label: 'Elle' },
] as const)
export type ManufacturingSettingsConsumption = (typeof ManufacturingSettingsConsumptionOptions)[number]['value']

/** Onaylanan siparişten iş emri seçenekleri */
export const ManufacturingSettingsMakeToOrderOptions = translated([
  { value: 'off', label: 'Açılmaz' },
  { value: 'shortage', label: 'Stokta eksik kalan miktar için' },
  { value: 'always', label: 'Siparişin tamamı için' },
] as const)
export type ManufacturingSettingsMakeToOrder = (typeof ManufacturingSettingsMakeToOrderOptions)[number]['value']

/** Atölye ekranında operatör seçenekleri */
export const ManufacturingSettingsShopfloorSignInOptions = translated([
  { value: 'user', label: 'Oturumdaki kullanıcı' },
  { value: 'badge', label: 'Kart okutarak' },
] as const)
export type ManufacturingSettingsShopfloorSignIn = (typeof ManufacturingSettingsShopfloorSignInOptions)[number]['value']

export interface ManufacturingSettingsDto {
  /** Malzeme tüketimi */
  readonly consumption: ManufacturingSettingsConsumption
  /** Operasyonlar sırayla yapılır */
  readonly enforceSequence: boolean
  /** Üretim fazlası toleransı (%) */
  readonly overTolerance: string
  /** Genel üretim gideri payı (%) */
  readonly overheadRate: string
  /** Onaylanan siparişten iş emri */
  readonly makeToOrder: ManufacturingSettingsMakeToOrder
  /** Planlama ufku (gün) */
  readonly mrpHorizonDays: number
  /** Dondurulan günler */
  readonly mrpFreezeDays: number
  /** Geç gelen açık belge için beklenen gün */
  readonly mrpLateSupplyDays: number
  /** Varsayılan tedarik süresi (gün) */
  readonly mrpBuyLeadDays: number
  /** Rotasız ürünün üretim süresi (gün) */
  readonly mrpProduceLeadDays: number
  /** Emniyet stoğu hesaba katılır */
  readonly mrpSafetyStock: boolean
  /** Açık belgeler için değişiklik önerilir */
  readonly mrpActions: boolean
  /** Öne alma eşiği (gün) */
  readonly mrpAdvanceMargin: number
  /** Erteleme eşiği (gün) */
  readonly mrpPostponeMargin: number
  /** Her gece otomatik planlanır */
  readonly mrpNightly: boolean
  /** Atölye ekranında operatör */
  readonly shopfloorSignIn: ManufacturingSettingsShopfloorSignIn
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetManufacturingSettings = defineQuery<Record<string, never>, ManufacturingSettingsDto>('manufacturing.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateManufacturingSettings = defineCommand<
  Partial<{ [K in keyof ManufacturingSettingsDto]: NonNullable<ManufacturingSettingsDto[K]> }> & { readonly version: number },
  ManufacturingSettingsDto
>('manufacturing.update-settings.v1')
