/**
 * Stok analiz raporları (Modül Kitapçığı stock, "Raporlar"): stok yaşlandırma, ABC analizi, devir
 * hızı ve ölü stok. Hepsi hareketlerden hesaplanır. "Tüketim" müşteriye, üretime ya da fireye giden
 * çıkıştır; depolar arası transfer tüketim sayılmaz.
 */
import { defineQuery } from '@atlas/sdk'

interface ProductCells {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
}

/** Yaşlandırma dilimleri: 0–30, 31–60, 61–90, 91–180, 180+ gün. */
export const AGING_BUCKETS = ['0–30', '31–60', '61–90', '91–180', '180+'] as const

export interface AgingRowDto extends ProductCells {
  readonly warehouseId: string
  readonly warehouseCode: string
  /** Ölçek 3 */
  readonly qty: string
  /** Ölçek 2 */
  readonly value: string
  /** Dilim başına miktar (AGING_BUCKETS sırasıyla). Eldeki miktar en yeni girişlerden kalmış sayılır (FIFO). */
  readonly buckets: readonly string[]
  /** Miktarla ağırlıklı ortalama yaş (gün) */
  readonly averageAge: number
  readonly oldestDate: string | null
}

export interface AgingReportDto {
  readonly asOf: string
  readonly buckets: readonly string[]
  readonly rows: readonly AgingRowDto[]
}

export type AbcClass = 'A' | 'B' | 'C'

export interface AbcRowDto extends ProductCells {
  /** Dönemdeki tüketim miktarı, ölçek 3 */
  readonly qty: string
  /** Dönemdeki tüketim değeri (maliyetle), ölçek 2 */
  readonly value: string
  /** Toplam içindeki pay, yüzde, ölçek 2 */
  readonly share: string
  readonly cumulativeShare: string
  readonly class: AbcClass
}

export interface AbcReportDto {
  readonly from: string
  readonly to: string
  readonly currencyCode: string
  readonly totalValue: string
  readonly rows: readonly AbcRowDto[]
  readonly summary: ReadonlyArray<{ readonly class: AbcClass; readonly count: number; readonly value: string; readonly share: string }>
}

export interface TurnoverRowDto extends ProductCells {
  /** Dönem başı ve sonu stok değeri, ölçek 2 */
  readonly openingValue: string
  readonly closingValue: string
  readonly averageValue: string
  /** Dönemdeki tüketimin maliyeti, ölçek 2 */
  readonly consumedValue: string
  /** Tüketim / ortalama stok, ölçek 2; ortalama stok sıfırsa null */
  readonly turnover: string | null
  /** Dönem gün sayısı / devir hızı; devir sıfırsa null */
  readonly daysOnHand: number | null
}

export interface TurnoverReportDto {
  readonly from: string
  readonly to: string
  readonly days: number
  readonly rows: readonly TurnoverRowDto[]
}

export interface DeadStockRowDto extends ProductCells {
  readonly warehouseId: string
  readonly warehouseCode: string
  readonly qty: string
  readonly value: string
  /** Son tüketim tarihi; hiç tüketilmediyse null */
  readonly lastConsumedOn: string | null
  /** Son tüketimden (yoksa ilk girişten) bu yana geçen gün */
  readonly idleDays: number
}

export interface DeadStockReportDto {
  readonly asOf: string
  readonly idleDays: number
  readonly currencyCode: string
  readonly totalValue: string
  readonly rows: readonly DeadStockRowDto[]
}

/** İzin: stock.valuation.read. */
export const GetAgingReport = defineQuery<{ readonly asOf?: string; readonly warehouseId?: string }, AgingReportDto>(
  'stock.report-aging.v1'
)
/** İzin: stock.valuation.read. A: değerin ilk %80'i, B: sonraki %15, C: kalan. Varsayılan dönem son 365 gün. */
export const GetAbcReport = defineQuery<{ readonly from?: string; readonly to?: string; readonly warehouseId?: string }, AbcReportDto>(
  'stock.report-abc.v1'
)
/** İzin: stock.valuation.read. Varsayılan dönem son 365 gün. */
export const GetTurnoverReport = defineQuery<
  { readonly from?: string; readonly to?: string; readonly warehouseId?: string },
  TurnoverReportDto
>('stock.report-turnover.v1')
/** İzin: stock.valuation.read. Eldeki ama verilen gün sayısı (varsayılan 180) boyunca tüketilmeyen stok. */
export const GetDeadStockReport = defineQuery<{ readonly idleDays?: number; readonly warehouseId?: string }, DeadStockReportDto>(
  'stock.report-dead-stock.v1'
)
