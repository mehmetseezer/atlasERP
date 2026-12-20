/** Tedarikçi değerlendirme (Modül Kitapçığı 15.1 "zamanında teslim, kalite, fiyat"; 15.4 purchase_supplier_scores). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface SupplierScoreDto {
  readonly supplierId: string
  readonly supplierName: string
  /** YYYY-AA; özet satırında boş */
  readonly period: string
  /** Beklenen tarihi olan kabul hareketi sayısı */
  readonly receiptsMeasured: number
  readonly receiptsOnTime: number
  /** Zamanında teslim oranı (%), ölçüm yoksa boş */
  readonly onTimeRate: string
  readonly qtyReceived: string
  readonly qtyReturned: string
  /** İade oranı (%): iade edilen / kabul edilen miktar */
  readonly returnRate: string
  readonly qtyInspected: string
  readonly qtyRejected: string
  /** Kalite red oranı (%): quality modülünden; yoksa boş */
  readonly qualityRejectRate: string
  readonly billsMeasured: number
  /** Fiyat sapması (%): fatura birim fiyatının sipariş net birim fiyatından ortalama sapması, işaretli */
  readonly priceVariance: string
}

export interface SupplierScorecardDto {
  readonly supplierId: string
  readonly supplierName: string
  /** Seçilen aralığın toplamından hesaplanan oranlar */
  readonly total: SupplierScoreDto
  readonly periods: readonly SupplierScoreDto[]
}

/** İzin: purchase.supplier-score.read. Aralıktaki dönemler tedarikçi bazında toplanır (boşsa son 12 ay). */
export const ListSupplierScores = defineQuery<{ readonly from?: string; readonly to?: string }, SupplierScoreDto[]>(
  'purchase.list-supplier-scores.v1'
)
/** İzin: purchase.supplier-score.read */
export const GetSupplierScorecard = defineQuery<
  { readonly supplierId: string; readonly from?: string; readonly to?: string },
  SupplierScorecardDto
>('purchase.get-supplier-scorecard.v1')
/** İzin: purchase.settings.manage. Okuma modelini satın alma kayıtlarından baştan kurar. */
export const RebuildSupplierScores = defineCommand<Record<string, never>, { readonly periods: number }>(
  'purchase.rebuild-supplier-scores.v1'
)
