/** Satın alma siparişi (Modül Kitapçığı 15.4 purchase_orders, 15.5, 15.8). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { PurchaseMoveDto } from './receipts.ts'

export type PurchaseOrderStatusDto = 'draft' | 'pending_approval' | 'confirmed' | 'done' | 'cancelled'
export type ReceiptStatusDto = 'none' | 'partial' | 'full'
export type BillPolicyDto = 'received' | 'ordered'

export interface DocumentTotalsDto {
  readonly subtotal: string
  readonly discount: string
  readonly tax: string
  readonly withholding: string
  readonly total: string
  readonly totalLocal: string
}

export interface PurchaseOrderDto {
  readonly id: string
  readonly number: string
  readonly status: PurchaseOrderStatusDto
  readonly supplierId: string
  readonly supplierCode: string
  readonly supplierName: string
  readonly contactPersonId: string | null
  readonly orderDate: string
  readonly expectedDate: string
  readonly currencyCode: string
  readonly rate: string
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly warehouseId: string | null
  readonly buyerUserId: string | null
  readonly agreementId: string | null
  readonly rfqId: string | null
  readonly supplierRef: string
  readonly billPolicy: BillPolicyDto
  readonly receiptStatus: ReceiptStatusDto
  readonly billStatus: ReceiptStatusDto
  readonly approvalRequestId: string | null
  readonly approvalReason: string
  readonly cancelReason: string
  readonly confirmedAt: string
  /** Tedarikçiye iletildiği an; iletilmediyse boş */
  readonly sentAt: string
  readonly sentTo: string
  /** Tedarikçinin siparişi teyit ettiği an */
  readonly acknowledgedAt: string
  /** Tedarikçinin söz verdiği teslim günü; yoksa boş */
  readonly promisedDate: string
  /** Teslim günü geçti, mal tamamlanmadı */
  readonly isLate: boolean
  readonly totals: DocumentTotalsDto
  readonly notesSupplier: string
  readonly notesInternal: string
  readonly version: number
  readonly createdAt: string
}

export interface PurchaseOrderLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly variantCode: string
  readonly supplierProductCode: string
  readonly description: string
  readonly qtyOrdered: string
  readonly qtyReceived: string
  readonly qtyBilled: string
  readonly qtyReturned: string
  readonly uomCode: string
  readonly unitPrice: string
  readonly priceSource: 'manual' | 'supplier_price' | 'agreement' | 'last_purchase'
  readonly discount: string
  readonly taxRate: string
  readonly withholdingCode: string
  readonly gross: string
  readonly discountAmount: string
  readonly subtotal: string
  readonly tax: string
  readonly withholding: string
  readonly total: string
  readonly expectedDate: string
  readonly requisitionLineId: string | null
}

export interface PurchaseOrderDetailDto extends PurchaseOrderDto {
  readonly lines: readonly PurchaseOrderLineDto[]
  /** Mal kabul ve fatura belgeleri */
  readonly moves: readonly PurchaseMoveDto[]
}

export interface PurchaseOrderLineInput {
  readonly variantId: string
  readonly description?: string
  readonly qty: string
  readonly uomCode?: string
  /** Boşsa iş kuralı 1 sırasıyla bulunur */
  readonly unitPrice?: string
  readonly discount?: string
  readonly withholdingCode?: string
  readonly expectedDate?: string
  readonly requisitionLineId?: string
}

export interface PurchaseOrderInput {
  readonly supplierId: string
  readonly contactPersonId?: string
  readonly orderDate?: string
  readonly expectedDate?: string
  readonly currencyCode?: string
  readonly paymentTermId?: string
  readonly incoterm?: string
  readonly warehouseId?: string
  readonly buyerUserId?: string
  readonly supplierRef?: string
  readonly billPolicy?: BillPolicyDto
  readonly notesSupplier?: string
  readonly notesInternal?: string
  readonly lines?: readonly PurchaseOrderLineInput[]
}

export interface PurchaseOrderBillingDto {
  /** Yeni taslak açılabilir: finance kurulu, izin var, faturalanabilir miktar var, açık taslak yok */
  readonly canBill: boolean
  /** Siparişin kesinleşmemiş alış faturası */
  readonly openBillId: string | null
}

export interface PurchaseOrderFilter {
  readonly supplierId?: string
  readonly status?: string
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.order.read. Kayıt kuralı "kendi siparişleri" (buyer_user_id). */
export const ListPurchaseOrders = defineQuery<PurchaseOrderFilter, PurchaseOrderDto[]>('purchase.list-orders.v1')
/** İzin: purchase.order.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePurchaseOrders = defineQuery<{ readonly status?: string; readonly grid: PageRequest }, PageResult<PurchaseOrderDto>>(
  'purchase.page-orders.v1'
)
/** İzin: purchase.order.read */
export const GetPurchaseOrder = defineQuery<{ readonly id: string }, PurchaseOrderDetailDto>('purchase.get-order.v1')
/** İzin: purchase.order.read. "Alış faturası aç" düğmesinin durumu. */
export const GetPurchaseOrderBilling = defineQuery<{ readonly id: string }, PurchaseOrderBillingDto>(
  'purchase.get-order-billing.v1'
)
/**
 * İzin: purchase.order.read. Onaylı siparişlerde henüz kabul edilmemiş miktar (sipariş birimi).
 * stock ikmal hesabı bunu kullanmaz (bağımlılık yönü); bilgi ve raporlama içindir.
 */
export const GetOpenPurchaseQty = defineQuery<
  { readonly variantId: string; readonly warehouseId?: string },
  { readonly variantId: string; readonly qty: string; readonly orderCount: number }
>('purchase.get-open-purchase-qty.v1')
/** İzin: purchase.order.export */
export const ExportPurchaseOrders = defineQuery<
  PurchaseOrderFilter,
  { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
>('purchase.export-orders.v1')

/** İzin: purchase.order.create */
export const CreatePurchaseOrder = defineCommand<PurchaseOrderInput, PurchaseOrderDetailDto>('purchase.create-order.v1')
/** İzin: purchase.order.update (yalnızca taslak) */
export const UpdatePurchaseOrder = defineCommand<PurchaseOrderInput & Ref, PurchaseOrderDetailDto>(
  'purchase.update-order.v1'
)
/** İzin: purchase.order.update. Satır listesi bütün olarak gönderilir; tutarlar baştan hesaplanır. */
export const SavePurchaseOrderLines = defineCommand<
  Ref & { readonly lines: readonly PurchaseOrderLineInput[] },
  PurchaseOrderDetailDto
>('purchase.save-order-lines.v1')
/** İzin: purchase.order.confirm. Onay kuralı varsa `pending_approval`, değilse `confirmed`. */
export const ConfirmPurchaseOrder = defineCommand<Ref, PurchaseOrderDetailDto>('purchase.confirm-order.v1')
/** İzin: purchase.order.cancel. Kabul veya fatura yoksa. */
export const CancelPurchaseOrder = defineCommand<Ref & { readonly reason: string }, PurchaseOrderDetailDto>(
  'purchase.cancel-order.v1'
)
/**
 * Faturalanabilir miktardan finance'ta alış faturası taslağı açar (iş kuralı 6). Siparişin açık
 * taslağı varsa yenisi açılmaz, o taslak döner. finance'ın finance.vendor-bill.read ve
 * finance.vendor-bill.create izinleri gerekir.
 */
export const BillPurchaseOrder = defineCommand<Ref, { readonly invoiceId: string; readonly created: boolean }>(
  'purchase.bill-order.v1'
)
/** İzin: purchase.order.close */
export const ClosePurchaseOrder = defineCommand<Ref, PurchaseOrderDetailDto>('purchase.close-order.v1')
/** İzin: purchase.order.delete (taslak veya iptal) */
export const DeletePurchaseOrder = defineCommand<{ readonly id: string }, void>('purchase.delete-order.v1')
