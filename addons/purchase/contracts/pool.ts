/** Satın alınacaklar (ADR-0072): onaylı taleplerin siparişe dönmemiş satırları tek listede, tedarikçi seçenekleriyle. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface SupplierOfferDto {
  readonly supplierId: string
  readonly supplierName: string
  readonly unitPrice: string
  readonly currencyCode: string
  /** TRY karşılığı; kur yoksa boş */
  readonly unitPriceLocal: string
  readonly leadDays: number | null
  readonly source: 'agreement' | 'supplier_price'
  readonly isPreferred: boolean
}

export interface PoolLineDto {
  readonly lineId: string
  readonly requisitionId: string
  readonly requisitionNo: string
  readonly requestedByName: string
  readonly department: string
  readonly reason: string
  /** Katalog dışı satırda null */
  readonly variantId: string | null
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  readonly neededBy: string
  readonly warehouseId: string | null
  readonly estimatedPrice: string
  /** Açık teklif isteğinde bekliyorsa */
  readonly rfq: { readonly id: string; readonly number: string } | null
  /** Talepteki öneri, yoksa tercihli tedarikçi, yoksa en ucuz teklif */
  readonly supplierId: string | null
  /** Ucuzdan pahalıya */
  readonly offers: readonly SupplierOfferDto[]
}
/** İzin: purchase.order.create. İhtiyaç günü yakın olan önce gelir. */
export const ListRequisitionPool = defineQuery<Record<string, never>, PoolLineDto[]>('purchase.list-requisition-pool.v1')

export interface OrderPoolInput {
  readonly lines: ReadonlyArray<{ readonly lineId: string; readonly supplierId: string; /** Katalog dışı satırda */ readonly variantId?: string }>
}
/**
 * İzin: purchase.order.create. Seçilen satırlar tedarikçi ve depoya göre birleştirilip taslak siparişlere dönüşür; aynı ürün
 * tek satırda toplanır.
 */
export const OrderPoolLines = defineCommand<
  OrderPoolInput,
  { readonly orders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly supplierId: string }> }
>('purchase.order-pool-lines.v1')
