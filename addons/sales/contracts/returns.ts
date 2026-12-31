/**
 * Satış iadesi, proforma, raporlar ve çalışma alanı sözleşmeleri (Modül Kitapçığı sales,
 * üçüncü dilim).
 */
import type { MarginDto } from './performance.ts'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type ReturnStatusDto = 'draft' | 'confirmed' | 'cancelled'
export type RefundMethodDto = 'credit_note' | 'replacement'
export type ReturnConditionDto = 'resellable' | 'damaged'

export interface ReturnLineDto {
  readonly id: string
  readonly orderLineId: string
  readonly variantId: string | null
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string | null
  readonly condition: ReturnConditionDto
}

export interface SalesReturnDto {
  readonly id: string
  readonly number: string
  readonly status: ReturnStatusDto
  readonly orderId: string
  readonly orderNumber: string
  readonly customerId: string
  readonly customerCode: string
  readonly customerName: string
  readonly reasonId: string | null
  readonly returnDate: string
  readonly refundMethod: RefundMethodDto
  readonly notes: string
  readonly confirmedAt: string
  readonly version: number
}
export interface SalesReturnDetailDto extends SalesReturnDto {
  readonly lines: readonly ReturnLineDto[]
}

/** İade açılabilecek sipariş satırları: iade edilebilir = sevk edilen − onaylı iadeler. */
export interface ReturnableLineDto {
  readonly orderLineId: string
  readonly sequence: number
  readonly variantId: string
  readonly variantCode: string
  readonly description: string
  readonly uomCode: string | null
  readonly qtyDelivered: string
  readonly qtyReturned: string
  readonly qtyReturnable: string
}

/** Onaylı iadenin iade faturaları (finance kuruluysa). */
export interface SalesReturnInvoicingDto {
  /** Yeni taslak açılabilir: izin var, faturası kesinleşmiş iade miktarı var, açık taslak yok */
  readonly canInvoice: boolean
  /** Bu iadeden açılmış iade faturaları (iptal dahil) */
  readonly invoices: ReadonlyArray<{
    readonly id: string
    /** Taslakta boş */
    readonly number: string
    readonly status: 'draft' | 'pending_approval' | 'posted' | 'cancelled'
    readonly invoiceDate: string
  }>
}

export interface SalesReturnInput {
  readonly orderId: string
  readonly returnDate?: string
  readonly reasonId?: string
  readonly refundMethod?: RefundMethodDto
  readonly notes?: string
  readonly lines: ReadonlyArray<{
    readonly orderLineId: string
    readonly qty: string
    readonly condition?: ReturnConditionDto
  }>
}

export interface ReturnReasonDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly version: number
}

export const ListSalesReturns = defineQuery<
  { readonly orderId?: string; readonly status?: ReturnStatusDto },
  SalesReturnDto[]
>('sales.list-returns.v1')
/** İzin: sales.return.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageSalesReturns = defineQuery<{ readonly status?: ReturnStatusDto; readonly grid: PageRequest }, PageResult<SalesReturnDto>>(
  'sales.page-returns.v1'
)
export const GetSalesReturn = defineQuery<{ readonly id: string }, SalesReturnDetailDto>('sales.get-return.v1')
/** İzin: sales.return.read. "İade faturası aç" düğmesinin durumu ve açılmış iade faturaları. */
export const GetSalesReturnInvoicing = defineQuery<{ readonly id: string }, SalesReturnInvoicingDto>(
  'sales.get-return-invoicing.v1'
)
export const ListReturnableLines = defineQuery<{ readonly orderId: string }, ReturnableLineDto[]>(
  'sales.list-returnable-lines.v1'
)
export const ListReturnReasons = defineQuery<{ readonly includeInactive?: boolean }, ReturnReasonDto[]>(
  'sales.list-return-reasons.v1'
)
export const CreateSalesReturn = defineCommand<SalesReturnInput, SalesReturnDetailDto>('sales.create-return.v1')
export const UpdateSalesReturn = defineCommand<
  SalesReturnInput & { readonly id: string; readonly version: number },
  SalesReturnDetailDto
>('sales.update-return.v1')
/** İzin: sales.return.confirm. Sipariş satırlarının iade miktarını yazar, sales.return-confirmed.v1 yayımlar. */
export const ConfirmSalesReturn = defineCommand<
  { readonly id: string; readonly version: number },
  SalesReturnDetailDto
>('sales.confirm-return.v1')
export const CancelSalesReturn = defineCommand<{ readonly id: string; readonly version: number }, SalesReturnDetailDto>(
  'sales.cancel-return.v1'
)
/**
 * Onaylı iadeden iade faturası taslağı (iş kuralı 10); sipariş birden çok faturaya bölünmüşse fatura
 * başına bir taslak. İzin: sales.return.read ve finance.invoice.read, finance.invoice.create
 */
export const InvoiceSalesReturn = defineCommand<
  { readonly id: string },
  { readonly invoiceIds: readonly string[]; readonly created: boolean }
>('sales.invoice-return.v1')
export const DeleteSalesReturn = defineCommand<{ readonly id: string }, void>('sales.delete-return.v1')
export const SaveReturnReason = defineCommand<
  {
    readonly id?: string
    readonly version?: number
    readonly code: string
    readonly name: string
    readonly isActive?: boolean
  },
  ReturnReasonDto
>('sales.save-return-reason.v1')

/** Proforma (iş kuralı 12): ayrı seride numara bir kez verilir; mali kayıt oluşturmaz. */
export const IssueProforma = defineCommand<
  { readonly kind: 'quotation' | 'order'; readonly id: string },
  { readonly proformaNo: string }
>('sales.issue-proforma.v1')

// ---------------------------------------------------------------------------------------------
// Raporlar (izin sales.report.read) ve çalışma alanı
// ---------------------------------------------------------------------------------------------

export interface SalesSummaryRowDto {
  readonly key: string
  readonly label: string
  readonly sublabel: string
  readonly orderCount: number
  readonly qty: string
  readonly netLocal: string
  readonly totalLocal: string
  /** Maliyeti bilinen satırların marjı; gösterilmiyorsa ya da maliyet yoksa null */
  readonly margin: MarginDto | null
}
export interface SalesSummaryDto {
  readonly from: string
  readonly to: string
  readonly groupBy: 'customer' | 'rep' | 'team' | 'product' | 'month'
  readonly rows: readonly SalesSummaryRowDto[]
  readonly totals: { readonly orderCount: number; readonly netLocal: string; readonly totalLocal: string; readonly margin: MarginDto | null }
  /** Kâr marjı sütunları gösterilir (ayar açık ve product.cost.read var) */
  readonly showMargin: boolean
  /** Maliyeti bilinmediği için marja girmeyen satır sayısı */
  readonly missingCostCount: number
}

export interface OrderAgingDto {
  readonly asOf: string
  readonly buckets: ReadonlyArray<{
    readonly key: string
    readonly label: string
    readonly count: number
    readonly totalLocal: string
  }>
  readonly rows: ReadonlyArray<{
    readonly orderId: string
    readonly number: string
    readonly customerName: string
    readonly documentDate: string
    readonly ageDays: number
    readonly bucket: string
    readonly deliveryStatus: string
    readonly invoiceStatus: string
    readonly totalLocal: string
  }>
}

export interface PendingLineReportDto {
  readonly rows: ReadonlyArray<{
    readonly orderId: string
    readonly number: string
    readonly customerName: string
    readonly documentDate: string
    readonly requestedDate: string
    readonly sequence: number
    readonly variantCode: string
    readonly description: string
    readonly uomCode: string | null
    readonly qtyOrdered: string
    readonly qtyDelivered: string
    readonly qtyInvoiced: string
    /** Sevk bekleyen raporunda kalan sevk, faturalanmamış raporunda sevk edilip faturalanmayan */
    readonly qtyOpen: string
  }>
}

export interface SalesWorkspaceDto {
  readonly pendingApproval: number
  readonly onHold: number
  readonly toDeliver: number
  readonly openQuotations: number
  readonly monthTotalLocal: string
  readonly monthOrderCount: number
  readonly heldOrders: ReadonlyArray<{
    id: string
    number: string
    customerName: string
    totalLocal: string
    reason: string
  }>
  readonly approvalOrders: ReadonlyArray<{
    id: string
    number: string
    customerName: string
    totalLocal: string
    reason: string
  }>
  readonly quotations: ReadonlyArray<{
    id: string
    number: string
    customerName: string
    validUntil: string
    total: string
    currencyCode: string
    expiresSoon: boolean
  }>
  /** Onaya gönderilmiş, onaylanmayı bekleyen taslaklar */
  readonly submittedOrders: ReadonlyArray<{ id: string; number: string; customerName: string; totalLocal: string; submittedAt: string }>
  /** Henüz onaya gönderilmemiş taslak sipariş sayısı */
  readonly draftOrders: number
  /** Teslim tarihi geçmiş siparişler, en eskisi önce */
  readonly lateOrders: ReadonlyArray<{ id: string; number: string; customerName: string; dueDate: string; daysLate: number }>
  readonly lateCount: number
  /** Önümüzdeki yedi günün teslimleri */
  readonly upcomingDeliveries: ReadonlyArray<{ id: string; number: string; customerName: string; dueDate: string; deliveryStatus: string }>
  /** Takip günü gelmiş teklifler */
  readonly followUps: ReadonlyArray<{ id: string; number: string; customerName: string; followUpDate: string; note: string; total: string; currencyCode: string }>
  readonly topCustomers: ReadonlyArray<{
    customerId: string
    name: string
    code: string
    totalLocal: string
    orderCount: number
  }>
}

export const GetSalesSummary = defineQuery<
  { readonly from: string; readonly to: string; readonly groupBy: SalesSummaryDto['groupBy'] },
  SalesSummaryDto
>('sales.report-summary.v1')
export const GetOrderAging = defineQuery<{ readonly asOf?: string }, OrderAgingDto>('sales.report-order-aging.v1')
export const GetPendingDeliveries = defineQuery<Record<string, never>, PendingLineReportDto>(
  'sales.report-pending-deliveries.v1'
)
export const GetUninvoicedDeliveries = defineQuery<Record<string, never>, PendingLineReportDto>(
  'sales.report-uninvoiced-deliveries.v1'
)
export const GetSalesWorkspace = defineQuery<Record<string, never>, SalesWorkspaceDto>('sales.get-workspace.v1')
