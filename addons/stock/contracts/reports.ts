/** Stok raporları (Modül Kitapçığı stock, "Raporlar"). */
import { defineQuery } from '@atlas/sdk'

export interface InventoryRowDto {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly warehouseId: string
  readonly warehouseCode: string
  /** Ölçek 3 */
  readonly qty: string
  /** Ölçek 2 */
  readonly value: string
  /** value / qty, ölçek 4 */
  readonly unitCost: string
}

export interface InventoryReportDto {
  readonly asOf: string
  readonly currencyCode: string
  readonly rows: readonly InventoryRowDto[]
  readonly totals: ReadonlyArray<{ readonly warehouseId: string; readonly warehouseCode: string; readonly value: string }>
  readonly totalValue: string
}

export interface ExpiryRowDto {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly lotCode: string
  readonly expiryDate: string
  /** Negatifse tarihi geçmiş */
  readonly daysLeft: number
  readonly locationPath: string
  /** Malın sahibi cari; null ise şirketin malı */
  readonly ownerId: string | null
  readonly qty: string
}

export interface CountDifferenceRowDto {
  readonly countId: string
  readonly countNumber: string
  readonly countDate: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly locationPath: string
  readonly lotCode: string | null
  /** Malın sahibi cari; null ise şirketin malı */
  readonly ownerId: string | null
  readonly qtyExpected: string
  readonly qtyCounted: string
  readonly difference: string
  readonly value: string
}

/**
 * İzin: stock.valuation.read. Stok durumu (tarihe göre geriye dönük), depo bazında değer ve yıl
 * sonu envanter defteri için miktar ve değer: hareketlerden hesaplanır.
 */
export const GetInventoryReport = defineQuery<
  { readonly asOf?: string; readonly warehouseId?: string },
  InventoryReportDto
>('stock.report-inventory.v1')
/** İzin: stock.move.read. Son kullanma tarihi verilen gün içinde dolan (ya da geçmiş) eldeki lotlar. */
export const GetExpiryReport = defineQuery<{ readonly withinDays?: number; readonly warehouseId?: string }, ExpiryRowDto[]>(
  'stock.report-expiry.v1'
)
/** İzin: stock.count.read. Tamamlanmış sayımların farkları. */
export const GetCountDifferences = defineQuery<{ readonly from?: string; readonly to?: string }, CountDifferenceRowDto[]>(
  'stock.report-count-differences.v1'
)
