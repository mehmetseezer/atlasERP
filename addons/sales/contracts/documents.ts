/**
 * Satış sözleşmeleri (Modül Kitapçığı sales, "Sözleşmeler"): teklif, sipariş, müşteri ticari
 * ayarı, kayıp nedeni ve ayarlar. Tutarlar belge para biriminde ondalık metindir.
 */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type QuotationStatusDto = 'draft' | 'sent' | 'won' | 'lost' | 'expired' | 'superseded'
export type OrderStatusDto = 'draft' | 'pending_approval' | 'on_hold' | 'confirmed' | 'done' | 'cancelled'
export type LineTypeDto = 'product' | 'section' | 'note'
export type InvoicePolicyDto = 'ordered' | 'delivered'
export type DeliveryStatusDto = 'none' | 'partial' | 'full'
export type InvoiceStatusDto = 'none' | 'to_invoice' | 'partial' | 'full'

export interface SalesLineDto {
  readonly id: string
  readonly sequence: number
  readonly type: LineTypeDto
  readonly variantId: string | null
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string | null
  /** Fiyat listesinden bulunan fiyat (yoksa null) */
  readonly listPrice: string | null
  readonly unitPrice: string
  readonly priceIncludesTax: boolean
  readonly discounts: readonly [string, string, string]
  /** Zincir iskonto karşılığı tek oran, yüzde metni (ör. "14.5") */
  readonly discountPercent: string
  readonly taxRate: string
  readonly exemptionCode: string
  readonly withholdingCode: string
  readonly gross: string
  readonly discount: string
  readonly subtotal: string
  readonly tax: string
  readonly withholding: string
  readonly total: string
  readonly isOptional: boolean
  /** İskonto anlaşmadan geldiyse anlaşma kodları */
  readonly agreementCodes: readonly string[]
}

export interface OrderLineDto extends SalesLineDto {
  readonly qtyDelivered: string
  readonly qtyInvoiced: string
  readonly qtyReturned: string
  /** İş kuralı 8: fatura politikasına göre faturalanabilir kalan miktar */
  readonly qtyToInvoice: string
}

/** Siparişe işlenmiş sevk ya da fatura belgesi (stock ve finance olaylarından). */
export interface OrderMoveDto {
  readonly kind: 'delivery' | 'invoice'
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly lineId: string
  readonly qty: string
  readonly cancelled: boolean
  readonly at: string
}

export interface DocumentTotalsDto {
  readonly subtotal: string
  readonly discount: string
  readonly tax: string
  readonly withholding: string
  readonly total: string
  /** Şirket para birimindeki toplam */
  readonly totalLocal: string
}

interface DocumentBase {
  readonly id: string
  readonly number: string
  readonly customerId: string
  readonly customerCode: string
  readonly customerName: string
  readonly contactPersonId: string | null
  readonly invoiceAddressId: string | null
  readonly deliveryAddressId: string | null
  readonly documentDate: string
  readonly currencyCode: string
  readonly rate: string
  readonly pricelistId: string | null
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly salesRepUserId: string | null
  readonly totals: DocumentTotalsDto
  readonly notesCustomer: string
  readonly notesInternal: string
  readonly version: number
  readonly createdAt: string
}

export interface QuotationDto extends DocumentBase {
  /** Aynı numaralı teklifin sürümü; 1'den başlar */
  readonly revision: number
  /** Süresi dolan açık teklif `expired` döner */
  readonly status: QuotationStatusDto
  readonly validUntil: string
  readonly lostReasonId: string | null
  readonly lostNote: string
  readonly orderId: string | null
  readonly proformaNo: string
  /** Teklifi açan kayıt (CRM fırsatı); boşsa satıştan açılmıştır */
  readonly source: string
  /** Gönderildiği an; gönderilmediyse boş */
  readonly sentAt: string
  /** Müşterinin yeniden aranacağı gün */
  readonly followUpDate: string
  /** Son görüşme notu */
  readonly followUpNote: string
}
export interface QuotationRevisionDto {
  readonly id: string
  readonly revision: number
  readonly status: QuotationStatusDto
  readonly documentDate: string
  readonly total: string
  readonly currencyCode: string
}
export interface QuotationDetailDto extends QuotationDto {
  /** Teklifin bütün sürümleri, eskiden yeniye; revize edilmemişse yalnızca kendisi */
  readonly revisions: readonly QuotationRevisionDto[]
  readonly lines: readonly SalesLineDto[]
}

export interface SalesOrderDto extends DocumentBase {
  readonly status: OrderStatusDto
  readonly quotationId: string | null
  readonly customerPoNo: string
  readonly customerPoDate: string
  readonly requestedDate: string
  /** Müşteriye söz verilen teslim tarihi; boşsa istenen tarih geçerlidir */
  readonly committedDate: string
  /** Onaylı ve teslim tarihi geçmiş, sevkiyatı tamamlanmamış */
  readonly isLate: boolean
  /** Temsilcinin onaya gönderdiği an; gönderilmediyse boş */
  readonly submittedAt: string
  /** Sevk deposu; boşsa ana depo */
  readonly warehouseId: string | null
  readonly invoicePolicy: InvoicePolicyDto
  readonly deliveryStatus: DeliveryStatusDto
  readonly invoiceStatus: InvoiceStatusDto
  readonly holdReason: string
  readonly confirmedAt: string
  /** Son kredi kontrolünün sonucu: '', 'ok', 'warn', 'hold', 'released' */
  readonly creditCheckResult: string
  /** Kontrol anındaki toplam risk (yerel para birimi) */
  readonly creditTotal: string
  readonly approvalRequestId: string | null
  /** Onaya düşme nedeni (ör. iskonto üst sınırı aşıldı) */
  readonly approvalReason: string
  /** Verilmişse proforma numarası (mali belge değildir) */
  readonly proformaNo: string
}
export interface SalesOrderDetailDto extends SalesOrderDto {
  readonly lines: readonly OrderLineDto[]
  readonly moves: readonly OrderMoveDto[]
}

/** Belge başlığı girdisi (teklif ve sipariş ortak). */
export interface DocumentHeaderInput {
  readonly customerId: string
  readonly contactPersonId?: string
  readonly invoiceAddressId?: string
  readonly deliveryAddressId?: string
  readonly documentDate?: string
  readonly currencyCode?: string
  readonly pricelistId?: string
  readonly paymentTermId?: string
  readonly incoterm?: string
  readonly salesRepUserId?: string
  readonly notesCustomer?: string
  readonly notesInternal?: string
}

export interface QuotationInput extends DocumentHeaderInput {
  readonly validUntil?: string
  /** CreateQuotation: crm ve portal satırlarla birlikte açar */
  readonly lines?: SalesLineInput[]
  /** Teklifi açan kaydın kimliği (CRM fırsatı); teklif olaylarında `opportunityRef` olarak döner */
  readonly source?: string
}

export interface SalesOrderInput extends DocumentHeaderInput {
  readonly customerPoNo?: string
  readonly customerPoDate?: string
  readonly requestedDate?: string
  /** Sevk deposu (stock kuruluysa); boşsa ana depo */
  readonly warehouseId?: string
  readonly invoicePolicy?: InvoicePolicyDto
  readonly lines?: SalesLineInput[]
}

export interface SalesLineInput {
  readonly type?: LineTypeDto
  readonly variantId?: string
  readonly description?: string
  readonly qty?: string
  readonly uomCode?: string
  /** Boşsa fiyat listesinden bulunur (iş kuralı 1) */
  readonly unitPrice?: string
  /** Üç iskonto da verilmezse geçerli iskonto anlaşmaları uygulanır; "0" iskontosuz demektir (iş kuralı 2) */
  readonly discount1?: string
  readonly discount2?: string
  readonly discount3?: string
  readonly isOptional?: boolean
}

export interface CustomerTermsDto {
  readonly customerId: string
  readonly pricelistId: string | null
  /** Bu müşteride izin verilen en yüksek satır iskontosu (yüzde metni) */
  readonly maxDiscount: string | null
  readonly invoicePolicy: InvoicePolicyDto | null
  readonly notes: string
  readonly version: number
}

export interface LostReasonDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly version: number
}

export interface SalesSettingsDto {
  readonly quotationValidityDays: number
  readonly defaultInvoicePolicy: InvoicePolicyDto
  readonly discountLevels: 1 | 2 | 3
  readonly creditCheck: 'off' | 'warn' | 'block'
  readonly deliveryTolerance: string
  readonly showMargin: boolean
  /** stock kurulu değilken onaylanan sipariş sevk edilmiş sayılır */
  readonly deliverWithoutStock: boolean
  /** Gönderilen teklifin kaç gün sonra takip edileceği */
  readonly followUpDays: number
  readonly version: number
}

/** Belge ekranı için seçenek listeleri (diğer modüllerden okunur). */
export interface SalesLookupsDto {
  readonly customers: ReadonlyArray<{ id: string; code: string; name: string }>
  readonly variants: ReadonlyArray<{ id: string; code: string; name: string }>
  readonly pricelists: ReadonlyArray<{ id: string; code: string; name: string; currencyCode: string }>
  readonly currencies: readonly string[]
  readonly paymentTerms: ReadonlyArray<{ id: string; name: string }>
  readonly incoterms: ReadonlyArray<{ code: string; name: string }>
  readonly users: ReadonlyArray<{ id: string; name: string }>
  readonly lostReasons: ReadonlyArray<{ id: string; name: string }>
  readonly units: ReadonlyArray<{ code: string; name: string }>
  /** Etkin depolar; stock kurulu değilse ya da görme izni yoksa boş */
  readonly warehouses: ReadonlyArray<{ id: string; code: string; name: string }>
}

/** Müşteri seçilince belgeye önerilen varsayılanlar. */
export interface CustomerDefaultsDto {
  readonly customerId: string
  readonly currencyCode: string
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly salesRepUserId: string | null
  readonly pricelistId: string | null
  readonly invoiceAddressId: string | null
  readonly deliveryAddressId: string | null
  readonly addresses: ReadonlyArray<{ id: string; type: string; text: string }>
  readonly people: ReadonlyArray<{ id: string; name: string }>
  readonly riskStatus: string
}

export interface OrderInvoicingDto {
  /** Yeni taslak açılabilir: finance kurulu, izin var, faturalanabilir miktar var, açık taslak yok */
  readonly canInvoice: boolean
  /** Siparişin kesinleşmemiş faturası */
  readonly openInvoiceId: string | null
}

export interface ListFilter {
  readonly status?: string
  readonly customerId?: string
}

// --- Sorgular -------------------------------------------------------------------------------

/** `source`: yalnızca bu kayıttan açılan teklifler (CRM fırsatı) */
/** Liste satırı: belge ve temsilcisinin adı */
export type QuotationListDto = QuotationDto & { readonly salesRepName: string }
export type SalesOrderListDto = SalesOrderDto & { readonly salesRepName: string }

export const ListQuotations = defineQuery<ListFilter & { readonly source?: string }, QuotationDto[]>('sales.list-quotations.v1')
/** İzin: sales.quotation.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageQuotations = defineQuery<{ readonly status?: string; readonly grid: PageRequest }, PageResult<QuotationListDto>>(
  'sales.page-quotations.v1'
)
export const GetQuotation = defineQuery<{ readonly id: string }, QuotationDetailDto>('sales.get-quotation.v1')
export const ListSalesOrders = defineQuery<ListFilter, SalesOrderDto[]>('sales.list-orders.v1')
/** İzin: sales.order.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageSalesOrders = defineQuery<{ readonly status?: string; readonly grid: PageRequest }, PageResult<SalesOrderListDto>>(
  'sales.page-orders.v1'
)
export const GetSalesOrder = defineQuery<{ readonly id: string }, SalesOrderDetailDto>('sales.get-order.v1')
/** İzin: sales.order.read. "Faturala" düğmesinin durumu (iş kuralı 8). */
export const GetOrderInvoicing = defineQuery<{ readonly id: string }, OrderInvoicingDto>('sales.get-order-invoicing.v1')
export const ListOpenOrdersByCustomer = defineQuery<{ readonly customerId: string }, SalesOrderDto[]>(
  'sales.list-open-orders-by-customer.v1'
)
/** Onaylı ama faturalanmamış sipariş tutarı (şirket para biriminde); finance risk hesabı da kullanır. */
export const GetOpenOrderExposure = defineQuery<
  { readonly customerId: string; readonly excludeOrderId?: string },
  { readonly amount: string; readonly currencyCode: string; readonly orderCount: number }
>('sales.get-open-order-exposure.v1')
export const GetSalesLookups = defineQuery<Record<string, never>, SalesLookupsDto>('sales.get-lookups.v1')
export const GetCustomerDefaults = defineQuery<{ readonly customerId: string }, CustomerDefaultsDto>(
  'sales.get-customer-defaults.v1'
)
export const ListCustomerTerms = defineQuery<Record<string, never>, CustomerTermsDto[]>('sales.list-customer-terms.v1')
export const GetCustomerTerms = defineQuery<{ readonly customerId: string }, CustomerTermsDto>(
  'sales.get-customer-terms.v1'
)
export const ListLostReasons = defineQuery<{ readonly includeInactive?: boolean }, LostReasonDto[]>(
  'sales.list-lost-reasons.v1'
)
export const GetSalesSettings = defineQuery<Record<string, never>, SalesSettingsDto>('sales.get-settings.v1')

// --- Komutlar -------------------------------------------------------------------------------

export const CreateQuotation = defineCommand<QuotationInput, QuotationDetailDto>('sales.create-quotation.v1')
export const UpdateQuotation = defineCommand<
  QuotationInput & { readonly id: string; readonly version: number },
  QuotationDetailDto
>('sales.update-quotation.v1')
/** Satırların tamamını değiştirir; fiyat, vergi ve toplamlar yeniden hesaplanır. */
export const SaveQuotationLines = defineCommand<
  { readonly id: string; readonly version: number; readonly lines: SalesLineInput[] },
  QuotationDetailDto
>('sales.save-quotation-lines.v1')
export const SendQuotation = defineCommand<{ readonly id: string; readonly version: number }, QuotationDetailDto>(
  'sales.send-quotation.v1'
)
/**
 * Gönderilmiş ya da süresi dolmuş teklifin yeni revizyonunu taslak olarak açar; eskisi `superseded` olur. Satırlar
 * ve fiyatlar aynen gelir, geçerlilik süresi yenilenir. İzin: sales.quotation.update
 */
export const ReviseQuotation = defineCommand<{ readonly id: string; readonly version: number }, QuotationDetailDto>(
  'sales.revise-quotation.v1'
)
export const MarkQuotationWon = defineCommand<{ readonly id: string; readonly version: number }, QuotationDetailDto>(
  'sales.mark-quotation-won.v1'
)
export const MarkQuotationLost = defineCommand<
  { readonly id: string; readonly version: number; readonly reasonId: string; readonly note?: string },
  QuotationDetailDto
>('sales.mark-quotation-lost.v1')
/** Tekliften sipariş açar; opsiyonel satırlardan yalnızca seçilenler aktarılır (iş kuralı 13). */
export const ConfirmQuotation = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly optionalLineIds?: string[]
    readonly customerPoNo?: string
    readonly requestedDate?: string
  },
  { readonly orderId: string; readonly orderNumber: string }
>('sales.confirm-quotation.v1')
export const DeleteQuotation = defineCommand<{ readonly id: string }, void>('sales.delete-quotation.v1')

export const CreateSalesOrder = defineCommand<SalesOrderInput, SalesOrderDetailDto>('sales.create-order.v1')
export const UpdateSalesOrder = defineCommand<
  SalesOrderInput & { readonly id: string; readonly version: number },
  SalesOrderDetailDto
>('sales.update-order.v1')
export const SaveSalesOrderLines = defineCommand<
  { readonly id: string; readonly version: number; readonly lines: SalesLineInput[] },
  SalesOrderDetailDto
>('sales.save-order-lines.v1')
export const ConfirmSalesOrder = defineCommand<{ readonly id: string; readonly version: number }, SalesOrderDetailDto>(
  'sales.confirm-order.v1'
)
export const CancelSalesOrder = defineCommand<
  { readonly id: string; readonly version: number; readonly reason: string },
  SalesOrderDetailDto
>('sales.cancel-order.v1')
export const CloseSalesOrder = defineCommand<{ readonly id: string; readonly version: number }, SalesOrderDetailDto>(
  'sales.close-order.v1'
)
export const DeleteSalesOrder = defineCommand<{ readonly id: string }, void>('sales.delete-order.v1')
/**
 * Faturalanabilir miktardan finance'ta taslak satış faturası açar (iş kuralı 8). Siparişin açık
 * taslağı varsa yenisi açılmaz, o taslak döner. finance'ın finance.invoice.read ve
 * finance.invoice.create izinleri gerekir.
 */
export const InvoiceSalesOrder = defineCommand<
  { readonly id: string; readonly version: number },
  { readonly invoiceId: string; readonly created: boolean }
>('sales.invoice-order.v1')
/** Sevk emri iptal edilmiş siparişin sevk edilmemiş miktarı için yeni sevk emri açar (iş kuralı 6). */
export const RequestOrderDelivery = defineCommand<
  { readonly id: string; readonly version: number },
  SalesOrderDetailDto
>('sales.request-order-delivery.v1')
/** Yeni sevk emri açılabilir mi: onaylı sipariş, sevk edilmemiş miktar var, açık sevk emri yok. */
export const CanRequestOrderDelivery = defineQuery<{ readonly id: string }, boolean>(
  'sales.can-request-order-delivery.v1'
)
/** Kredi blokesini kaldırır (on_hold → confirmed). İzin: sales.order.release-hold */
export const ReleaseSalesOrderHold = defineCommand<
  { readonly id: string; readonly version: number; readonly note: string },
  SalesOrderDetailDto
>('sales.release-order-hold.v1')

export const SaveCustomerTerms = defineCommand<
  {
    readonly customerId: string
    readonly pricelistId?: string
    readonly maxDiscount?: string
    readonly invoicePolicy?: InvoicePolicyDto
    readonly notes?: string
  },
  CustomerTermsDto
>('sales.save-customer-terms.v1')
export const SaveLostReason = defineCommand<
  {
    readonly id?: string
    readonly version?: number
    readonly code: string
    readonly name: string
    readonly isActive?: boolean
  },
  LostReasonDto
>('sales.save-lost-reason.v1')
export const UpdateSalesSettings = defineCommand<
  /** `followUpDays` verilmezse kayıtlı değer korunur */
  Omit<SalesSettingsDto, 'version' | 'followUpDays'> & { readonly version: number; readonly followUpDays?: number },
  SalesSettingsDto
>('sales.update-settings.v1')
