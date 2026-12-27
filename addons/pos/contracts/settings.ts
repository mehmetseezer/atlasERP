/** Perakende ayarları (üreten: atlas make:settings). İzin: pos.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Stok düşümü seçenekleri */
export const PosSettingsStockTimingOptions = translated([
  { value: 'immediate', label: 'Her fişte anında' },
  { value: 'shift_close', label: 'Vardiya kapanışında toplu' },
] as const)
export type PosSettingsStockTiming = (typeof PosSettingsStockTimingOptions)[number]['value']

export interface PosSettingsDto {
  /** Stok düşümü */
  readonly stockTiming: PosSettingsStockTiming
  /** Stok yetmese de satışa izin ver */
  readonly allowNegativeStock: boolean
  /** Kasiyer iskonto sınırı (%) */
  readonly discountLimit: string
  /** Kasa farkı onay eşiği (TL) */
  readonly differenceLimit: string
  /** Fişsiz iadeye izin ver */
  readonly returnWithoutReceipt: boolean
  /** Çevrim dışı süre sınırı (saat) */
  readonly offlineHours: number
  /** Toplu faturayı kendiliğinden kesinleştir */
  readonly postInvoice: boolean
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetPosSettings = defineQuery<Record<string, never>, PosSettingsDto>('pos.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePosSettings = defineCommand<
  Partial<{ [K in keyof PosSettingsDto]: NonNullable<PosSettingsDto[K]> }> & { readonly version: number },
  PosSettingsDto
>('pos.update-settings.v1')
