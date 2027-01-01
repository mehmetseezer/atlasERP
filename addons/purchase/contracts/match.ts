/** Üçlü eşleştirme farkları ve satın alma raporları (Modül Kitapçığı 15.6 iş kuralı 6, 15.11). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type MatchTypeDto = 'price' | 'qty'
export type MatchStatusDto = 'open' | 'accepted' | 'rejected' | 'void'

export interface MatchExceptionDto {
  readonly id: string
  readonly orderId: string
  readonly orderNo: string
  readonly supplierId: string
  readonly supplierName: string
  readonly lineId: string
  readonly lineSequence: number
  readonly variantCode: string
  readonly description: string
  readonly billId: string
  readonly billNo: string
  readonly type: MatchTypeDto
  /** Fiyat farkında sipariş birim fiyatı (iskonto sonrası), miktar farkında faturalanabilecek miktar */
  readonly expected: string
  /** Fiyat farkında fatura birim fiyatı, miktar farkında faturalanan toplam miktar */
  readonly actual: string
  readonly qty: string
  readonly currencyCode: string
  readonly status: MatchStatusDto
  readonly note: string
  readonly resolvedBy: string | null
  readonly resolvedAt: string
  readonly version: number
  readonly createdAt: string
}

/** İzin: purchase.order.read (kayıt kuralı "kendi siparişleri" uygulanır) */
export const ListMatchExceptions = defineQuery<
  { readonly status?: MatchStatusDto; readonly orderId?: string },
  MatchExceptionDto[]
>('purchase.list-match-exceptions.v1')

/**
 * İzin: purchase.match.resolve. Kabul edilen fiyat farkı stok maliyetine yansıtılır (stock
 * kuruluysa AdjustReceiptCost); reddedilen farkta faturanın ödeme blokesi finance'ta kalır.
 */
export const ResolveMatchException = defineCommand<
  { readonly id: string; readonly version: number; readonly decision: 'accept' | 'reject'; readonly note?: string },
  MatchExceptionDto
>('purchase.resolve-match-exception.v1')

export interface PurchaseReportDto {
  readonly from: string
  readonly to: string
  /** Satın alma özeti: onaylı ve tamamlanmış siparişler, yerel para */
  readonly bySupplier: ReadonlyArray<{
    readonly supplierId: string
    readonly supplierName: string
    readonly orderCount: number
    readonly totalLocal: string
  }>
  readonly byBuyer: ReadonlyArray<{
    readonly buyerUserId: string | null
    readonly buyerName: string
    readonly orderCount: number
    readonly totalLocal: string
  }>
  /**
   * Siparişsiz alımlar: finansta kesinleşen, satın alma siparişinden gelmeyen alış faturaları (iadeler düşülür).
   * finance kurulu değilse ya da görme izni yoksa null (ADR-0075).
   */
  readonly withoutOrder: ReadonlyArray<{
    readonly supplierId: string
    readonly supplierName: string
    readonly billCount: number
    readonly totalLocal: string
  }> | null
  /** Açık siparişler ve geciken teslimatlar */
  readonly openOrders: ReadonlyArray<{
    readonly orderId: string
    readonly number: string
    readonly supplierName: string
    readonly expectedDate: string
    readonly receiptStatus: string
    readonly totalLocal: string
    readonly late: boolean
  }>
  /** Fiyat değişim analizi: dönemdeki ilk ve son birim fiyat, en düşük ve en yüksek */
  readonly priceChanges: ReadonlyArray<{
    readonly variantId: string
    readonly variantCode: string
    readonly variantName: string
    readonly currencyCode: string
    readonly first: string
    readonly last: string
    readonly min: string
    readonly max: string
    readonly purchases: number
  }>
  /** Eşleştirme farkları sayısı (duruma göre) */
  readonly exceptions: Readonly<Record<MatchStatusDto, number>>
  /** Talep–sipariş süresi: onaydan ilk siparişe ortalama gün (aktarılmış talepler) */
  readonly requisitionLeadDays: string
  /** Sözleşme kullanımı: etkin ve süresi dolmuş sözleşmelerin satır bazında taahhüt ve çekilen miktarı */
  readonly agreementUsage: ReadonlyArray<{
    readonly agreementId: string
    readonly number: string
    readonly supplierName: string
    readonly status: 'active' | 'expired'
    readonly validTo: string
    readonly variantName: string
    readonly qtyCommitted: string
    readonly qtyOrdered: string
    /** Taahhüt yoksa boş */
    readonly usagePercent: string
  }>
}

/** İzin: purchase.report.read. Tarih aralığı sipariş tarihine göre; boşsa son 90 gün. */
export const GetPurchaseReport = defineQuery<{ readonly from?: string; readonly to?: string }, PurchaseReportDto>(
  'purchase.get-report.v1'
)
