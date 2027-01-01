/** Teklif isteği (RFQ), tedarikçi teklifleri ve karşılaştırma (Modül Kitapçığı 15.4, 15.5, iş kuralı 3). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type RfqStatusDto = 'draft' | 'sent' | 'bids_received' | 'awarded' | 'cancelled'

export interface RfqLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  readonly estimatedPrice: string
  readonly requisitionLineIds: readonly string[]
}

export interface BidLineDto {
  readonly rfqLineId: string
  readonly unitPrice: string
  readonly discount: string
  readonly qtyOffered: string
  readonly leadDays: number | null
  /** Satır bu teklife verildi */
  readonly isAwarded: boolean
}

export interface BidDto {
  readonly id: string
  readonly supplierId: string
  readonly supplierName: string
  readonly receivedAt: string
  readonly validUntil: string
  readonly currencyCode: string
  readonly paymentTermId: string | null
  readonly leadDays: number | null
  readonly notes: string
  readonly isWinner: boolean
  readonly lines: readonly BidLineDto[]
}

export interface RfqDto {
  readonly id: string
  readonly number: string
  readonly status: RfqStatusDto
  readonly supplierIds: readonly string[]
  readonly supplierNames: readonly string[]
  readonly deadline: string
  readonly currencyCode: string
  readonly termsText: string
  readonly estimatedTotal: string
  readonly buyerUserId: string | null
  readonly winnerBidId: string | null
  readonly awardReason: string
  readonly orderId: string | null
  /** Gönderildiği an; taslakta boş */
  readonly sentAt: string
  readonly orderNo: string
  readonly bidCount: number
  readonly version: number
  readonly createdAt: string
}

export interface RfqDetailDto extends RfqDto {
  /** Teklif isteğinden açılan siparişler; kalemler bölündüyse birden çok olur */
  readonly orders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly status: string; readonly supplierName: string }>
  /** İsteğin e-postayla gittiği tedarikçiler */
  readonly mailedSupplierIds: readonly string[]
  readonly lines: readonly RfqLineDto[]
  readonly bids: readonly BidDto[]
}

export interface RfqInput {
  readonly supplierIds: readonly string[]
  readonly deadline?: string
  /** Teklif para birimi önerisi; tedarikçi teklifinde farklı olabilir */
  readonly currencyCode?: string
  readonly termsText?: string
  readonly lines: ReadonlyArray<{
    readonly variantId: string
    readonly qty: string
    readonly uomCode?: string
    readonly description?: string
    readonly estimatedPrice?: string
    readonly requisitionLineIds?: readonly string[]
  }>
}

export interface BidInput {
  readonly rfqId: string
  readonly supplierId: string
  readonly receivedAt?: string
  readonly validUntil?: string
  readonly currencyCode?: string
  readonly paymentTermId?: string
  readonly leadDays?: number
  readonly notes?: string
  readonly lines: ReadonlyArray<{
    readonly rfqLineId: string
    readonly unitPrice: string
    readonly discount?: string
    readonly qtyOffered?: string
    readonly leadDays?: number
  }>
}

/** Karşılaştırma tablosu (iş kuralı 3): birim fiyat yerel paraya çevrilir, en düşük vurgulanır. */
export interface RfqComparisonDto {
  readonly rfqId: string
  readonly date: string
  readonly lines: ReadonlyArray<{
    readonly rfqLineId: string
    readonly description: string
    readonly qty: string
    readonly uomCode: string
    /** Bu satırda en düşük yerel birim fiyatı veren teklif */
    readonly lowestBidId: string | null
    readonly offers: ReadonlyArray<{
      readonly bidId: string
      /** İskonto sonrası birim fiyat, teklif para biriminde */
      readonly unitPrice: string
      /** İskonto sonrası birim fiyat, TL */
      readonly unitPriceLocal: string
      readonly qtyOffered: string
      readonly leadDays: number | null
    }>
  }>
  readonly bids: ReadonlyArray<{
    readonly bidId: string
    readonly supplierId: string
    readonly supplierName: string
    readonly currencyCode: string
    /** Kur yoksa boş */
    readonly rate: string
    readonly total: string
    readonly totalLocal: string
    readonly paymentTermName: string
    readonly leadDays: number | null
    /** Bütün satırlara teklif verdi mi */
    readonly complete: boolean
    readonly lowest: boolean
    readonly isWinner: boolean
  }>
  readonly lowestBidId: string | null
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.rfq.read */
export const ListRfqs = defineQuery<{ readonly status?: RfqStatusDto }, RfqDto[]>('purchase.list-rfqs.v1')
/** İzin: purchase.rfq.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRfqs = defineQuery<{ readonly status?: RfqStatusDto; readonly grid: PageRequest }, PageResult<RfqDto>>('purchase.page-rfqs.v1')
/** İzin: purchase.rfq.read */
export const GetRfq = defineQuery<{ readonly id: string }, RfqDetailDto>('purchase.get-rfq.v1')
/** İzin: purchase.rfq.read */
export const GetRfqComparison = defineQuery<{ readonly id: string }, RfqComparisonDto>('purchase.get-rfq-comparison.v1')
/** İzin: purchase.rfq.create */
export const CreateRfq = defineCommand<RfqInput, RfqDetailDto>('purchase.create-rfq.v1')
/** İzin: purchase.rfq.create (yalnızca taslak) */
export const UpdateRfq = defineCommand<RfqInput & Ref, RfqDetailDto>('purchase.update-rfq.v1')
/**
 * İzin: purchase.rfq.create. Taslak → gönderildi; tutar eşiğini aşan RFQ'da en az tedarikçi sayısı
 * (parametreler) aranır.
 */
export const SendRfq = defineCommand<Ref, RfqDetailDto>('purchase.send-rfq.v1')
/** İzin: purchase.rfq.create. Tedarikçi teklifi girilir veya güncellenir (tedarikçi başına bir teklif). */
export const SaveBid = defineCommand<BidInput, RfqDetailDto>('purchase.save-bid.v1')
export interface AwardRfqInput extends Ref {
  /** Bütün satırlar bu teklife verilir */
  readonly bidId?: string
  /** Satır satır seçim; `bidId` verilmezse zorunludur. Seçilmeyen satır siparişe dönmez. */
  readonly lines?: ReadonlyArray<{ readonly rfqLineId: string; readonly bidId: string }>
  readonly reason?: string
  /** Kazanan fiyatları tedarikçi fiyat listesine yazar (izin: purchase.supplier-price.manage) */
  readonly savePrices?: boolean
}
/**
 * İzin: purchase.rfq.award. Kazanan seçilir ve kazanan her tedarikçiye taslak sipariş açılır; en düşük
 * teklif seçilmediyse gerekçe zorunludur (parametre).
 */
export const AwardRfq = defineCommand<AwardRfqInput, RfqDetailDto>('purchase.award-rfq.v1')
/** İzin: purchase.rfq.create */
export const CancelRfq = defineCommand<Ref, RfqDetailDto>('purchase.cancel-rfq.v1')
