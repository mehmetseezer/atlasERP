/**
 * Fatura sözleşmeleri (Modül Kitapçığı finance, "Sözleşmeler"). Satış yönlü faturalar
 * (`finance.invoice.*` izinleri) ve satıcı faturaları (`finance.vendor-bill.*`) aynı biçimi paylaşır;
 * komutlar ayrıdır, böylece izinler tarafa göre denetlenir. Satış iadesi satış tarafının, alış iadesi
 * satıcı faturası tarafının komut ve izinlerini kullanır.
 *
 * Tutarlar belge para biriminde ondalık metindir ("1250.00"); birim fiyat ölçek 4, miktar ölçek 3.
 */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { SettlementDto } from './ledger.ts'

/** `freelance`: serbest meslek makbuzu, `expense_slip`: gider pusulası; ikisi de alış tarafındadır. */
export type InvoiceTypeDto = 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'freelance' | 'expense_slip'
/** Alış faturası dışında elle açılan alış belgeleri */
export type PurchaseDocumentDto = 'freelance' | 'expense_slip'
export type InvoiceDirectionDto = 'out' | 'in'
export type InvoiceStatusDto = 'draft' | 'pending_approval' | 'posted' | 'cancelled'
export type PaymentStateDto = 'unpaid' | 'partial' | 'paid'
export type EDocumentPolicyDto = 'auto' | 'skip'
/** `landed`: yalnızca alışta; navlun, gümrük gibi mal maliyetine dağıtılacak masraf (ADR-0071) */
export type AccountRoleDto = 'goods' | 'service' | 'expense' | 'asset' | 'landed' | 'service_cost'

/** Kaynak belge bağı: finance kaynak modülü bilmez, yalnızca bu bağı saklar. */
export interface InvoiceSourceDto {
  /** Kaynak modül: `sales`, `purchase`, `project`… */
  readonly module: string
  /** Belge türü: `sales.order`, `purchase.order`… */
  readonly type: string
  readonly id: string
}
export interface InvoiceLineSourceDto extends InvoiceSourceDto {
  readonly lineId: string
}

export interface DispatchRefDto {
  readonly no: string
  /** Sevk tarihi YYYY-AA-GG (VUK 231/5: 7 gün kuralı) */
  readonly date: string
}

export interface InvoiceLineInput {
  /** Ürün (product kuruluysa); boşsa açıklama zorunludur */
  readonly variantId?: string
  readonly description?: string
  readonly qty: string
  /** Boşsa ürünün satış/alış birimi, ürün yoksa C62 (adet) */
  readonly uomCode?: string
  readonly unitPrice: string
  /** İskonto yüzdesi: "10" veya "2,5" */
  readonly discount?: string
  /** Boşsa ürünün satış/alış vergileri; ürün yoksa vergisiz */
  readonly taxIds?: readonly string[]
  /** KDV tevkifatı GİB kodu (ör. 601) */
  readonly withholdingCode?: string
  /** KDV istisna kodu (ör. 301 ihracat) */
  readonly exemptionCode?: string
  readonly accountRole?: AccountRoleDto
  readonly source?: InvoiceLineSourceDto
}

export interface InvoiceInput {
  readonly partnerId: string
  /** Boşsa bugün */
  readonly invoiceDate?: string
  /** Boşsa ödeme koşulundan, o da yoksa fatura tarihi */
  readonly dueDate?: string
  /** Boşsa carinin müşteri/tedarikçi ödeme koşulu */
  readonly paymentTermId?: string
  /** Boşsa carinin para birimi, o da yoksa TRY */
  readonly currencyCode?: string
  /** Bize gelen faturada (alış, satış iadesi) karşı tarafın fatura numarası */
  readonly supplierInvoiceNo?: string
  readonly dispatchRefs?: readonly DispatchRefDto[]
  readonly notes?: string
  readonly lines?: readonly InvoiceLineInput[]
}

/** Asıl faturadan iade: hangi satırdan ne kadar. */
export interface ReturnLineInput {
  /** Asıl fatura satırı */
  readonly lineId: string
  readonly qty: string
}
export interface CreateReturnInput {
  readonly invoiceId: string
  /** Boşsa bugün */
  readonly invoiceDate?: string
  /** Boşsa asıl faturanın iade edilmemiş bütün miktarları */
  readonly lines?: readonly ReturnLineInput[]
}

/**
 * Kaynak modülün iade belgesi (satış iadesi, satın alma iadesi). İade satırı siparişe bağlıdır; hangi
 * faturadan iade edileceğini finance bulur, çünkü sipariş birden çok faturaya bölünmüş olabilir.
 */
export interface SourceReturnInput {
  /** İade belgesi; açılan iade faturalarının kaynağı olur */
  readonly source: InvoiceSourceDto
  /** İadenin siparişi: asıl fatura satırlarının kaynak bağı */
  readonly order: InvoiceSourceDto
  readonly lines: ReadonlyArray<{
    /** Sipariş satırı */
    readonly lineId: string
    /** Bu iade belgesindeki miktar */
    readonly qty: string
    /** Sipariş satırında faturası beklenen bütün onaylı iadelerin toplamı (bu belge dahil) */
    readonly returnedQty: string
    readonly uomCode?: string
  }>
}
export interface SourceReturnDto {
  /** İade belgesinden açılmış iade faturaları (iptal dahil) */
  readonly invoices: readonly InvoiceRefDto[]
  /** Kesinleşmiş faturalardan iade faturası açılabilecek miktar var ve açık taslak yok */
  readonly canCreate: boolean
}
export interface SourceReturnResult {
  /** Açılan taslaklar; açık taslak varsa onlar */
  readonly invoiceIds: readonly string[]
  readonly created: boolean
}

export interface InvoiceLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string | null
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  readonly unitPrice: string
  /** İskonto yüzdesi */
  readonly discountRate: string
  readonly discountAmount: string
  readonly netAmount: string
  readonly taxAmount: string
  readonly withheldAmount: string
  readonly taxIds: readonly string[]
  /** Okunur vergi oranları: "%20" */
  readonly taxText: string
  readonly withholdingCode: string
  readonly exemptionCode: string
  readonly accountRole: AccountRoleDto
  readonly source: InvoiceLineSourceDto | null
}

export interface InvoiceTaxDto {
  readonly taxId: string
  readonly type: string
  readonly taxCode: string
  /** "1/5" */
  readonly rate: string
  readonly baseAmount: string
  readonly amount: string
  readonly withholdingCode: string
  readonly withheldAmount: string
  readonly exemptionCode: string
}

export interface InstallmentDto {
  readonly dueDate: string
  readonly amount: string
  readonly residual: string
}

export interface InvoiceDto {
  readonly id: string
  /** Taslakta boş; kesinleşince seriden verilir (iş kuralı 1) */
  readonly number: string
  readonly direction: InvoiceDirectionDto
  readonly type: InvoiceTypeDto
  readonly status: InvoiceStatusDto
  readonly paymentState: PaymentStateDto | null
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly invoiceDate: string
  readonly dueDate: string
  /** Vade elle verildi; değilse ödeme koşulundan hesaplanır */
  readonly dueDateManual: boolean
  readonly paymentTermId: string | null
  readonly currencyCode: string
  readonly rate: string
  readonly totals: {
    readonly subtotal: string
    readonly discount: string
    readonly tax: string
    readonly withholding: string
    readonly total: string
    /** Tahsil edilecek / ödenecek: toplam − tevkifat − stopaj */
    readonly payable: string
    readonly totalLocal: string
    readonly payableLocal: string
  }
  /** Kapatılmamış tutar (belge para birimi) */
  readonly residual: string
  readonly supplierInvoiceNo: string
  readonly returnOfInvoiceId: string | null
  readonly dispatchRefs: readonly DispatchRefDto[]
  readonly source: InvoiceSourceDto | null
  readonly approvalRequestId: string | null
  readonly cancelReason: string
  /** Ödemesi durdurulan alış faturasının nedeni; boşsa ödenebilir */
  readonly holdReason: string
  /** `skip`: e-belge kullanan şirkette de bu fatura e-belgeye çevrilmez */
  readonly edocumentPolicy: EDocumentPolicyDto
  readonly notes: string
  readonly postedAt: string
  readonly version: number
  readonly createdAt: string
}

export interface InvoiceRefDto {
  readonly id: string
  readonly number: string
  readonly status: InvoiceStatusDto
  readonly invoiceDate: string
  readonly payable: string
}

/** Asıl fatura satırının iade durumu. */
export interface ReturnableLineDto {
  readonly lineId: string
  readonly description: string
  readonly uomCode: string
  readonly unitPrice: string
  /** Asıl faturadaki miktar */
  readonly qty: string
  /** Bu iadede en çok girilebilecek miktar */
  readonly returnable: string
  /** Bu iadedeki miktar */
  readonly selected: string
}

export interface InvoiceDetailDto extends InvoiceDto {
  /** İade faturasında asıl fatura */
  readonly returnOf: InvoiceRefDto | null
  /** Bu faturanın iptal edilmemiş iadeleri */
  readonly returns: readonly InvoiceRefDto[]
  /** Asıl faturaya bağlı taslak iadede asıl faturanın satırları */
  readonly returnableLines: readonly ReturnableLineDto[]
  readonly lines: readonly InvoiceLineDto[]
  readonly taxes: readonly InvoiceTaxDto[]
  readonly installments: readonly InstallmentDto[]
  /** Bu faturayı kapatan tahsilat, ödeme veya iade */
  readonly settlements: readonly SettlementDto[]
  /** Taslakta elle seçilmiş kısmi tevkifatın KDV dahil tutarı alt sınırı aşmıyor (iş kuralı 3) */
  readonly withholdingBelowLimit: { readonly codes: readonly string[]; readonly limit: string } | null
}

export interface InvoiceFilter {
  readonly status?: InvoiceStatusDto
  readonly partnerId?: string
  readonly type?: InvoiceTypeDto
  /** İade faturaları listelenmez */
  readonly excludeReturns?: boolean
}

/** Kaynak modülden gelen satış yönlü taslak (iş kuralı 15). */
export interface CreateInvoiceDraftInput {
  readonly partnerId: string
  readonly lines: readonly InvoiceLineInput[]
  readonly source: InvoiceSourceDto
  readonly currencyCode?: string
  readonly invoiceDate?: string
  /** Kaynak belgenin ödeme koşulu; boşsa carininki */
  readonly paymentTermId?: string
  readonly notes?: string
  readonly dispatchRefs?: readonly DispatchRefDto[]
  /** `skip`: belgesi başka yolla düzenlenmiş satış (yazar kasa fişi, perakende e-Arşiv); fatura e-belgeye çevrilmez */
  readonly edocumentPolicy?: EDocumentPolicyDto
  /** Asıl faturası tek tek gösterilemeyen iadelerin toplu faturası (perakende iadeleri) */
  readonly isReturn?: boolean
  /** İadede karşı tarafın belge numarası; şirket carisinin iadesi numarasız kesinleşmez */
  readonly supplierInvoiceNo?: string
  /** Aynı anahtarla ikinci çağrı yeni taslak açmaz, ilk taslağı döner (kabul 6) */
  readonly idempotencyKey: string
}

export interface CreateVendorBillDraftInput {
  readonly partnerId: string
  readonly lines: readonly InvoiceLineInput[]
  readonly source: InvoiceSourceDto
  readonly currencyCode?: string
  readonly invoiceDate?: string
  /** Kaynak belgenin ödeme koşulu; boşsa carininki */
  readonly paymentTermId?: string
  readonly notes?: string
  readonly supplierInvoiceNo?: string
  readonly idempotencyKey: string
}

export interface InvoiceLookupsDto {
  readonly partners: ReadonlyArray<{ id: string; code: string; name: string }>
  readonly variants: ReadonlyArray<{ id: string; code: string; name: string }>
  readonly units: ReadonlyArray<{ code: string; name: string }>
  readonly currencies: readonly string[]
  readonly paymentTerms: ReadonlyArray<{ id: string; name: string }>
  readonly taxes: ReadonlyArray<{ id: string; name: string; type: string }>
  readonly withholdings: ReadonlyArray<{ code: string; name: string }>
  readonly exemptions: ReadonlyArray<{ code: string; name: string }>
  readonly productInstalled: boolean
}

type Ref = { readonly id: string; readonly version: number }
type Lines = Ref & { readonly lines: readonly InvoiceLineInput[] }
type Cancel = Ref & { readonly reason: string }

// --- Satış yönlü faturalar (finance.invoice.*) ---------------------------------------------------

export const ListInvoices = defineQuery<InvoiceFilter, InvoiceDto[]>('finance.list-invoices.v1')
/** İzin: finance.invoice.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageInvoices = defineQuery<InvoiceFilter & { readonly grid: PageRequest }, PageResult<InvoiceDto>>('finance.page-invoices.v1')
export const GetInvoice = defineQuery<{ readonly id: string }, InvoiceDetailDto>('finance.get-invoice.v1')
/** Kaynak belgenin fatura durumunu görmek için (sales sipariş ekranı). */
export const ListInvoicesBySource = defineQuery<InvoiceSourceDto, InvoiceDto[]>('finance.list-invoices-by-source.v1')
export const ExportInvoices = defineQuery<
  InvoiceFilter,
  { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
>('finance.export-invoices.v1')
/** `isReturn`: asıl faturası sistemde olmayan satış iadesi (elle satır girilir). */
export const CreateInvoice = defineCommand<InvoiceInput & { readonly isReturn?: boolean }, InvoiceDetailDto>(
  'finance.create-invoice.v1'
)
export const UpdateInvoice = defineCommand<InvoiceInput & Ref, InvoiceDetailDto>('finance.update-invoice.v1')
export const SaveInvoiceLines = defineCommand<Lines, InvoiceDetailDto>('finance.save-invoice-lines.v1')
export const PostInvoice = defineCommand<Ref, InvoiceDetailDto>('finance.post-invoice.v1')
export const CancelInvoice = defineCommand<Cancel, InvoiceDetailDto>('finance.cancel-invoice.v1')
export const DeleteInvoice = defineCommand<{ readonly id: string }, void>('finance.delete-invoice.v1')
export const CreateInvoiceDraft = defineCommand<CreateInvoiceDraftInput, InvoiceDetailDto>(
  'finance.create-invoice-draft.v1'
)

/** Kesinleşmiş satış faturasından satış iade faturası taslağı (iş kuralı 5). İzin: finance.invoice.create */
export const CreateReturnInvoice = defineCommand<CreateReturnInput, InvoiceDetailDto>(
  'finance.create-return-invoice.v1'
)
/** Kaynak iade belgesinin iade faturaları. İzin: finance.invoice.read */
export const GetSourceReturn = defineQuery<SourceReturnInput, SourceReturnDto>('finance.get-source-return.v1')
/**
 * Kaynak iade belgesinden iade taslakları: miktar siparişin kesinleşmiş faturalarına en eskisinden
 * başlayarak dağıtılır, fatura başına bir taslak açılır. İzin: finance.invoice.create
 */
export const CreateSourceReturnInvoices = defineCommand<
  SourceReturnInput & { readonly notes?: string },
  SourceReturnResult
>('finance.create-source-return-invoices.v1')
/** Taslak iadenin miktarları. İzin: finance.invoice.update */
export const SaveReturnLines = defineCommand<Ref & { readonly lines: readonly ReturnLineInput[] }, InvoiceDetailDto>(
  'finance.save-return-lines.v1'
)

// --- Satıcı faturaları (finance.vendor-bill.*) ---------------------------------------------------

export const ListVendorBills = defineQuery<InvoiceFilter, InvoiceDto[]>('finance.list-vendor-bills.v1')
/** İzin: finance.bill.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageVendorBills = defineQuery<InvoiceFilter & { readonly grid: PageRequest }, PageResult<InvoiceDto>>('finance.page-vendor-bills.v1')
export const GetVendorBill = defineQuery<{ readonly id: string }, InvoiceDetailDto>('finance.get-vendor-bill.v1')
export const ListVendorBillsBySource = defineQuery<InvoiceSourceDto, InvoiceDto[]>(
  'finance.list-vendor-bills-by-source.v1'
)
export const ExportVendorBills = defineQuery<
  InvoiceFilter,
  { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, string>> }
>('finance.export-vendor-bills.v1')
/** `isReturn`: asıl faturası sistemde olmayan alış iadesi (elle satır girilir). */
export const CreateVendorBill = defineCommand<
  InvoiceInput & { readonly isReturn?: boolean; readonly document?: PurchaseDocumentDto },
  InvoiceDetailDto
>('finance.create-vendor-bill.v1')
export const UpdateVendorBill = defineCommand<InvoiceInput & Ref, InvoiceDetailDto>('finance.update-vendor-bill.v1')
export const SaveVendorBillLines = defineCommand<Lines, InvoiceDetailDto>('finance.save-vendor-bill-lines.v1')
export const PostVendorBill = defineCommand<Ref, InvoiceDetailDto>('finance.post-vendor-bill.v1')
export const CancelVendorBill = defineCommand<Cancel, InvoiceDetailDto>('finance.cancel-vendor-bill.v1')
export const DeleteVendorBill = defineCommand<{ readonly id: string }, void>('finance.delete-vendor-bill.v1')
export const CreateVendorBillDraft = defineCommand<CreateVendorBillDraftInput, InvoiceDetailDto>(
  'finance.create-vendor-bill-draft.v1'
)

/** Kesinleşmiş alış faturasından alış iade faturası taslağı. İzin: finance.vendor-bill.create */
export const CreateVendorReturnInvoice = defineCommand<CreateReturnInput, InvoiceDetailDto>(
  'finance.create-vendor-return-invoice.v1'
)
/** Satın alma tarafının karşılıkları. İzin: finance.vendor-bill.read / finance.vendor-bill.create */
export const GetVendorSourceReturn = defineQuery<SourceReturnInput, SourceReturnDto>(
  'finance.get-vendor-source-return.v1'
)
export const CreateVendorSourceReturnInvoices = defineCommand<
  SourceReturnInput & { readonly notes?: string },
  SourceReturnResult
>('finance.create-vendor-source-return-invoices.v1')
export const SaveVendorReturnLines = defineCommand<
  Ref & { readonly lines: readonly ReturnLineInput[] },
  InvoiceDetailDto
>('finance.save-vendor-return-lines.v1')

/** Satış faturası ekranının seçenekleri (cariler müşteri). İzin: faturayı okuma; taslağı açan satışçı da görür. */
export const GetInvoiceLookups = defineQuery<Record<string, never>, InvoiceLookupsDto>('finance.get-invoice-lookups.v1')
/** Satıcı faturası ekranının seçenekleri (cariler tedarikçi) */
export const GetVendorBillLookups = defineQuery<Record<string, never>, InvoiceLookupsDto>('finance.get-vendor-bill-lookups.v1')
