/** Satın almacının karar verirken baktıkları (ADR-0072): tedarikçinin durumu, satırların stoğu ve fiyat geçmişi, belgeler, kuyruklar. */
import { defineQuery } from '@atlas/sdk'

export interface SupplierCardDto {
  readonly supplierId: string
  readonly riskStatus: 'normal' | 'watch' | 'blocked'
  /** Tedarikçiye borcumuz (TRY); alacaklıysak eksi, görülemiyorsa null */
  readonly payable: string | null
  readonly overdue: string | null
  /** Onaylı, tamamlanmamış öbür siparişler (TRY) */
  readonly openOrders: string
  readonly openOrderCount: number
  readonly lateOrderCount: number
  /** Son 12 ay zamanında teslim (%); ölçüm yoksa boş, görülemiyorsa null */
  readonly onTimeRate: string | null
  readonly returnRate: string | null
  readonly recentOrders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly date: string; readonly total: string; readonly currencyCode: string }>
}
/** İzin: purchase.order.read */
export const GetSupplierCard = defineQuery<{ readonly supplierId: string; readonly excludeOrderId?: string }, SupplierCardDto>('purchase.get-supplier-card.v1')

export interface PurchaseLineInsightDto {
  readonly lineId: string
  /** Serbest stok, satırın biriminde; stok kurulu değilse, ürün stoklanmıyorsa ya da görülemiyorsa null */
  readonly available: string | null
  readonly incoming: string | null
  /** Aynı birim ve para biriminde son alış, iskonto düşülmüş */
  readonly last: { readonly unitPrice: string; readonly date: string; readonly number: string; readonly supplierName: string; readonly changePercent: number | null } | null
  /** Bu miktarda geçerli, daha ucuz fiyatı olan tedarikçi */
  readonly cheaper: { readonly supplierId: string; readonly supplierName: string; readonly unitPrice: string; readonly currencyCode: string; readonly leadDays: number | null } | null
}
/** İzin: purchase.order.read */
export const GetPurchaseLineInsights = defineQuery<{ readonly id: string }, PurchaseLineInsightDto[]>('purchase.get-line-insights.v1')

export interface PurchaseOrderDocumentsDto {
  /** stok kurulu değilse ya da emirler görülemiyorsa null */
  readonly receipts: ReadonlyArray<{ readonly id: string; readonly number: string; readonly status: string; readonly isReturn: boolean; readonly scheduledDate: string; readonly doneDate: string }> | null
  /** finance kurulu değilse ya da faturalar görülemiyorsa null */
  readonly bills: ReadonlyArray<{
    readonly id: string
    readonly number: string
    readonly status: string
    readonly isReturn: boolean
    readonly date: string
    readonly dueDate: string
    readonly currencyCode: string
    readonly payable: string
    readonly residual: string
  }> | null
  readonly returns: ReadonlyArray<{ readonly id: string; readonly number: string; readonly status: string; readonly date: string }>
  readonly openMismatches: number
}
/** İzin: purchase.order.read */
export const GetPurchaseOrderDocuments = defineQuery<{ readonly id: string }, PurchaseOrderDocumentsDto>('purchase.get-order-documents.v1')

export interface BillablePurchaseOrdersDto {
  readonly rows: ReadonlyArray<{
    readonly orderId: string
    readonly version: number
    readonly number: string
    readonly supplierId: string
    readonly supplierName: string
    readonly currencyCode: string
    /** Faturası beklenen tutar, KDV dahil */
    readonly amount: string
    readonly amountLocal: string
    /** Son mal kabul günü; sipariş miktarından faturalanıyorsa boş olabilir */
    readonly lastReceipt: string
    readonly draftBillId: string | null
  }>
  readonly totalLocal: string
  readonly canBill: boolean
}
/** İzin: purchase.order.read. Malı gelmiş (ya da sipariş miktarından faturalanan) ama faturası işlenmemiş siparişler. */
export const ListBillablePurchaseOrders = defineQuery<Record<string, never>, BillablePurchaseOrdersDto>('purchase.list-billable-orders.v1')

interface WorkOrder {
  readonly id: string
  readonly number: string
  readonly supplierName: string
  readonly dueDate: string
  readonly total: string
  readonly currencyCode: string
}
export interface PurchaseWorkspaceDto {
  readonly monthTotalLocal: string
  readonly monthOrderCount: number
  readonly draftOrders: number
  readonly approvalOrders: readonly WorkOrder[]
  readonly lateOrders: ReadonlyArray<WorkOrder & { readonly daysLate: number }>
  readonly unsentOrders: readonly WorkOrder[]
  /** İletildi, teyit süresi doldu, yanıt yok */
  readonly unacknowledgedOrders: ReadonlyArray<WorkOrder & { readonly sentAt: string }>
  readonly toReceive: number
  /** Yedi gün içinde gelmesi beklenenler */
  readonly upcoming: ReadonlyArray<WorkOrder & { readonly partial: boolean; readonly acknowledged: boolean }>
  readonly openMismatches: number
}
/** İzin: purchase.order.read */
export const GetPurchaseWorkspace = defineQuery<Record<string, never>, PurchaseWorkspaceDto>('purchase.get-workspace.v1')
