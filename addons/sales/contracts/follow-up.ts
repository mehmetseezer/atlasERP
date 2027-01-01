/** Satış işinin takibi (ADR-0070): onaya gönderme, söz verilen tarih, teklif takibi, kopyalama ve belgenin çevresi. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { QuotationDetailDto, SalesOrderDetailDto } from './documents.ts'

type Ref = { readonly id: string; readonly version: number }

/** İzin: sales.order.update. Onay yetkisi olmayan temsilci taslağı onaylayacak kişinin listesine düşürür; ekip lideri bildirim alır. */
export const SubmitSalesOrder = defineCommand<Ref, SalesOrderDetailDto>('sales.submit-order.v1')
/** İzin: sales.order.confirm. Onaya gönderilen taslağı gerekçesiyle temsilciye geri verir. */
export const SendBackSalesOrder = defineCommand<Ref & { readonly note: string }, SalesOrderDetailDto>('sales.send-back-order.v1')
/** İzin: sales.order.confirm. Müşteriye söz verilen teslim tarihi; açık sevk emrinin tarihi de değişir. */
export const SetOrderPromiseDate = defineCommand<Ref & { readonly date: string; readonly note?: string }, SalesOrderDetailDto>(
  'sales.set-order-promise-date.v1'
)
/** İzin: sales.quotation.update. Müşteri görüşmesini not eder ve sonraki takip gününü yazar (`date` boşsa takip biter). */
export const PlanQuotationFollowUp = defineCommand<Ref & { readonly date?: string; readonly note?: string }, QuotationDetailDto>(
  'sales.plan-quotation-follow-up.v1'
)

export interface CopiedDocumentDto {
  readonly id: string
  /** Artık satılmadığı için kopyaya alınmayan ürünler */
  readonly skipped: readonly string[]
}
/**
 * Belgeyi bugünün tarihiyle yeni taslağa kopyalar. Fiyat ve iskonto güncel liste ve anlaşmalardan gelir; listede fiyatı
 * olmayan ürün eski fiyatını korur. İzin: yeni belge açma izni (sales.order.create ya da sales.quotation.create).
 */
export const CopySalesDocument = defineCommand<{ readonly kind: 'quotation' | 'order'; readonly id: string }, CopiedDocumentDto>(
  'sales.copy-document.v1'
)

/** Müşterinin satışçıya gereken özeti; tutarlar şirket para biriminde. */
export interface CustomerCardDto {
  readonly customerId: string
  readonly riskStatus: string
  /** Tanımlı değilse ya da kredi kontrolü kapalıysa null */
  readonly creditLimit: string | null
  /** Finans bakiyesi görülemiyorsa null: `available` yalnızca açık siparişlerle hesaplanır */
  readonly balance: string | null
  readonly overdue: string | null
  /** Onaylı ama faturalanmamış siparişler (`excludeOrderId` hariç) */
  readonly openOrders: string
  /** Limitten kalan; limit yoksa null */
  readonly available: string | null
  readonly recentOrders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly date: string; readonly total: string; readonly currencyCode: string; readonly status: string }>
}
/** İzin: sales.order.read */
export const GetCustomerCard = defineQuery<{ readonly customerId: string; readonly excludeOrderId?: string }, CustomerCardDto>('sales.get-customer-card.v1')

export interface LineInsightDto {
  readonly lineId: string
  /** Serbest stok, satırın biriminde; stok tutulmuyorsa ya da görülemiyorsa null */
  readonly available: string | null
  /** Yoldaki mal, satırın biriminde */
  readonly incoming: string | null
  readonly short: boolean
  /** Ürünün bu müşteriye son satışı (net birim fiyat, belgenin para birimiyle aynıysa) */
  readonly last: { readonly unitPrice: string; readonly date: string; readonly number: string } | null
}
/** İzin: sales.order.read. Belgenin ürün satırları için stok ve müşteriye verilen son fiyat. */
export const GetLineInsights = defineQuery<{ readonly kind: 'quotation' | 'order'; readonly id: string }, LineInsightDto[]>('sales.get-line-insights.v1')

export interface OrderDeliveryDto {
  readonly id: string
  readonly number: string
  readonly status: 'draft' | 'waiting' | 'ready' | 'done' | 'cancelled'
  readonly isReturn: boolean
  readonly scheduledDate: string
  readonly doneDate: string | null
}
export interface OrderInvoiceDto {
  readonly id: string
  /** Taslakta boş */
  readonly number: string
  readonly status: 'draft' | 'pending_approval' | 'posted' | 'cancelled'
  readonly isReturn: boolean
  readonly date: string
  readonly dueDate: string
  readonly currencyCode: string
  readonly payable: string
  /** Tahsil edilmemiş kısım */
  readonly residual: string
}
export interface OrderDocumentsDto {
  /** stock kurulu değilse ya da sevkler görülemiyorsa null */
  readonly deliveries: readonly OrderDeliveryDto[] | null
  /** finance kurulu değilse ya da satış faturaları görülemiyorsa null */
  readonly invoices: readonly OrderInvoiceDto[] | null
  readonly returns: ReadonlyArray<{ readonly id: string; readonly number: string; readonly status: string; readonly date: string }>
}
/** İzin: sales.order.read. Siparişten doğan sevk, fatura ve iadeler. */
export const GetOrderDocuments = defineQuery<{ readonly id: string }, OrderDocumentsDto>('sales.get-order-documents.v1')

export interface BillableOrderDto {
  readonly orderId: string
  readonly version: number
  readonly number: string
  readonly customerId: string
  readonly customerName: string
  readonly currencyCode: string
  /** Faturalanabilir miktarın KDV dahil tutarı */
  readonly amount: string
  readonly amountLocal: string
  /** Son sevk günü; sevk yoksa boş (sipariş miktarı faturalanır) */
  readonly lastDelivery: string
  /** Açık taslağı varsa faturalama ondan sürer */
  readonly draftInvoiceId: string | null
}
export interface BillableOrdersDto {
  readonly rows: readonly BillableOrderDto[]
  readonly totalLocal: string
  /** Kullanıcı fatura taslağı açabiliyor */
  readonly canInvoice: boolean
}
/** İzin: sales.order.read. Faturalanabilir miktarı olan siparişler, en eski sevk önce. */
export const ListBillableOrders = defineQuery<Record<string, never>, BillableOrdersDto>('sales.list-billable-orders.v1')

export type OutcomeGroup = 'rep' | 'customer' | 'month'
export interface OutcomeCountsDto {
  /** Gönderilen teklifler; yenilenen sürümler sayılmaz */
  readonly sent: number
  readonly open: number
  readonly won: number
  readonly lost: number
  readonly expired: number
  /** Kazanılanın sonuçlanana oranı, tam yüzde; sonuçlanan yoksa null */
  readonly winPercent: number | null
  /** KDV dahil, yerel para */
  readonly sentLocal: string
  readonly wonLocal: string
}
export interface QuotationOutcomesDto {
  readonly rows: ReadonlyArray<OutcomeCountsDto & { readonly key: string; readonly label: string }>
  readonly totals: OutcomeCountsDto
  readonly reasons: ReadonlyArray<{ readonly name: string; readonly count: number; readonly totalLocal: string }>
}
/** İzin: sales.report.read. Teklif tarihine göre sonuçlar ve kayıp nedenleri. */
export const GetQuotationOutcomes = defineQuery<{ readonly from: string; readonly to: string; readonly groupBy: OutcomeGroup }, QuotationOutcomesDto>(
  'sales.report-quotation-outcomes.v1'
)
