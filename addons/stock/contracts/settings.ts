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
  /** Kritik stok, SKT, geciken transfer ve sayım farkı bildirimlerinin alıcıları */
  readonly alertUserIds: readonly string[]
  /** SKT'si bu kadar gün içinde dolan lotlar bildirilir */
  readonly expiryAlertDays: number
  /** Onaylanan sayımın mutlak fark değeri bu tutarı aşarsa bildirim; boş = kapalı (ölçek 2) */
  readonly countAlertValue: string
  /** Depolar arası transferde mal karşı depo teslim alana kadar yoldadır */
  readonly transitReceipt: boolean
  /** Bu tutarı aşan düzeltme fişini açan kişi onaylayamaz; boş = sınır yok (ölçek 2) */
  readonly adjustmentLimit: string
  readonly version: number
}

type AlertFields = 'alertUserIds' | 'expiryAlertDays' | 'countAlertValue' | 'transitReceipt' | 'adjustmentLimit'
/** Bu alanlar verilmezse mevcut değerler korunur. */
export type StockSettingsInput = Omit<StockSettingsDto, 'version' | AlertFields> &
  Partial<Pick<StockSettingsDto, AlertFields>> & { readonly version: number }

/** İzin: stock.move.read */
export const GetStockSettings = defineQuery<Record<string, never>, StockSettingsDto>('stock.get-settings.v1')
/** İzin: stock.settings.manage */
export const UpdateStockSettings = defineCommand<StockSettingsInput, StockSettingsDto>('stock.update-settings.v1')
/** İzin: stock.move.read. Bildirim alıcısı seçilebilecek kullanıcılar. */
export const ListStockAlertUsers = defineQuery<Record<string, never>, Array<{ readonly id: string; readonly name: string }>>(
  'stock.list-alert-users.v1'
)
