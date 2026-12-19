/** Stok ayarları (Modül Kitapçığı stock, "Ayarlar"). Şirket başına tek kayıt. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type CostMethod = 'average' | 'fifo' | 'standard'

export interface StockSettingsDto {
  /** Eldekinden fazla çıkışa izin (iş kuralı 3); varsayılan kapalı */
  readonly negativeStock: boolean
  /** Ortalama maliyet şirket mi depo bazında mı tutulur */
  readonly costBasis: 'company' | 'warehouse'
  /** Kategoride yöntem seçilmemişse; LIFO seçeneği yoktur (iş kuralı 7) */
  readonly defaultCostMethod: CostMethod
  readonly deliverySteps: number
  readonly receiptSteps: number
  /** Otomatik rezervasyon: sipariş onayında, sevk emrinde ya da elle */
  readonly autoReserve: 'on_confirm' | 'on_delivery' | 'manual'
  readonly fefo: boolean
  /** Yeni sayımda "hareketleri dondur" varsayılanı */
  readonly countFreeze: boolean
  readonly barcodeRequired: boolean
  readonly version: number
}

export type StockSettingsInput = Omit<StockSettingsDto, 'version'> & { readonly version: number }

/** İzin: stock.move.read */
export const GetStockSettings = defineQuery<Record<string, never>, StockSettingsDto>('stock.get-settings.v1')
/** İzin: stock.settings.manage */
export const UpdateStockSettings = defineCommand<StockSettingsInput, StockSettingsDto>('stock.update-settings.v1')
