/** Stok tutarlılığı (Modül Kitapçığı stock, iş kuralı 1): quants hareketlerden yeniden hesaplanabilir. */
import { defineCommand } from '@atlas/sdk'

export interface QuantDifferenceDto {
  readonly variantId: string
  readonly variantCode: string
  readonly locationPath: string
  readonly lotCode: string | null
  /** quants tablosundaki miktar, ölçek 3 */
  readonly quantQty: string
  /** Hareketlerden hesaplanan miktar, ölçek 3 */
  readonly movesQty: string
}

export interface QuantCheckResult {
  /** Karşılaştırılan ürün × lokasyon × lot sayısı */
  readonly checked: number
  readonly differences: readonly QuantDifferenceDto[]
  /** `repair` verildiyse düzeltilen satır sayısı */
  readonly repaired: number
}

/**
 * İzin: stock.settings.manage. quants'ı hareketlerle karşılaştırır; `repair: true` ise farkları
 * hareketlere göre düzeltir (rezerve miktara dokunmaz) ve denetim kaydına yazar.
 */
export const CheckStockConsistency = defineCommand<{ readonly repair?: boolean }, QuantCheckResult>('stock.check-consistency.v1')
