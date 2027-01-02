/** Ürün bazında stok: özet liste, stok kartı ve stok ekstresi (ADR-0079). Yalnızca şirketin malı. */
import { defineQuery } from '@atlas/sdk'

export type StockState = 'ok' | 'low' | 'out' | 'negative'

export interface StockSummaryDto {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly onHand: string
  readonly reserved: string
  /** Karantina ve bloke */
  readonly blocked: string
  readonly available: string
  /** Başka depodan yola çıkmış */
  readonly inTransit: string
  /** Yeniden sipariş kuralındaki en az miktar; kural yoksa null. Depo seçilmezse depoların toplamı. */
  readonly minQty: string | null
  readonly state: StockState
}
/** İzin: stock.move.read. Stoğu ya da yeniden sipariş kuralı olan ürünler. */
export const ListStockSummary = defineQuery<{ readonly warehouseId?: string; readonly variantId?: string }, StockSummaryDto[]>('stock.list-stock-summary.v1')

export interface StockLedgerRowDto {
  readonly id: string
  readonly date: string
  readonly transferId: string | null
  /** Transfer numarası ya da hareketin açıklaması */
  readonly document: string
  readonly from: string
  readonly to: string
  readonly lotCode: string | null
  readonly in: string
  readonly out: string
  readonly balance: string
}
export interface StockDemandDto {
  readonly transferId: string
  readonly number: string
  readonly sourceNo: string
  readonly partnerId: string | null
  readonly warehouseId: string
  readonly date: string
  readonly qty: string
  readonly reserved: string
}
export interface StockSupplyDto {
  readonly date: string
  readonly warehouseId: string
  readonly qty: string
  readonly no: string
  /** Stok emri varsa */
  readonly transferId: string | null
}
export interface StockCardDto {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly total: StockSummaryDto
  readonly warehouses: ReadonlyArray<StockSummaryDto & { readonly warehouseId: string; readonly warehouseName: string }>
  /** Malı bekleyen ya da ayıran açık çıkış emirleri */
  readonly demands: readonly StockDemandDto[]
  /** Gelecek mal: açık kabuller, yoldaki transferler ve satın alma siparişleri */
  readonly supplies: readonly StockSupplyDto[]
  readonly ledger: { readonly opening: string; readonly totalIn: string; readonly totalOut: string; readonly closing: string; readonly rows: readonly StockLedgerRowDto[] }
}
/** İzin: stock.move.read. Ekstre verilen dönemin giriş ve çıkışlarıdır; depo verilirse yalnızca o deponun. Depo içi taşıma yazılmaz. */
export const GetStockCard = defineQuery<{ readonly variantId: string; readonly warehouseId?: string; readonly from: string; readonly to: string }, StockCardDto>('stock.get-stock-card.v1')
