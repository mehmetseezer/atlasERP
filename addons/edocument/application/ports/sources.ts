/** e-Belgenin diğer modüllerden okudukları (Mimari Kitapçık 4.4); uygulamaları infrastructure/adapters/ içindedir. */
import type { PrintDocument } from '@atlas/sdk'

export interface SourceInvoice {
  readonly id: string
  readonly number: string
  /** `sale`, `purchase_return`… */
  readonly type: string
  readonly status: string
  readonly partnerId: string
  readonly invoiceDate: string
  readonly dueDate: string
  readonly currencyCode: string
  readonly rate: string
  readonly notes: string
  /** `skip`: bu fatura e-belgeye çevrilmez */
  readonly edocumentPolicy: string
  readonly dispatchRefs: ReadonlyArray<{ readonly no: string; readonly date: string }>
  readonly returnOf: { readonly id: string } | null
  readonly totals: {
    readonly subtotal: string
    readonly discount: string
    readonly total: string
    readonly payable: string
  }
  readonly lines: ReadonlyArray<{
    readonly variantCode: string
    readonly description: string
    readonly qty: string
    readonly uomCode: string
    readonly unitPrice: string
    readonly discountRate: string
    readonly discountAmount: string
    readonly netAmount: string
    readonly withheldAmount: string
    readonly taxIds: readonly string[]
    readonly withholdingCode: string
    readonly exemptionCode: string
    /** Satırda yuvarlanan vergi; boşsa matrah × oran. KDV dahil fiyatla satılan perakende satırında fiyattan ayrılan tutardır. */
    readonly taxAmount?: string
  }>
  readonly taxes: ReadonlyArray<{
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
  }>
}

export interface InvoiceSummary {
  readonly id: string
  readonly type: string
  /** Taslakta boş */
  readonly number: string
  readonly status: string
  readonly partnerId: string
  readonly partnerName: string
  readonly invoiceDate: string
  readonly payable: string
  readonly currencyCode: string
}

export interface Invoices {
  /** Kesinleşmemiş satış ve alış iade faturaları; kullanıcının göremedikleri gelmez */
  pending(): Promise<readonly InvoiceSummary[]>
  /** Tarih aralığında kesinleşmiş satış ve alış iade faturaları */
  posted(from: string, to: string): Promise<readonly InvoiceSummary[]>
  get(id: string, type: string): Promise<SourceInvoice | undefined>
  /** Bize gelen asıl faturanın satıcıdaki numarası ve tarihi */
  supplierReference(id: string): Promise<{ number: string; date: string }>
}

/** Fatura adresi, il ve ilçe adları çözülmüş alıcı */
export interface Receiver {
  readonly id: string
  readonly name: string
  /** Gerçek kişide TCKN, tüzel kişide VKN; yoksa boş */
  readonly taxId: string
  readonly countryCode: string
  readonly countryName: string
  readonly taxOffice: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly postalCode: string
  readonly phone: string
  readonly email: string
  readonly website: string
  readonly mersisNo: string
}
export interface Receivers {
  get(partnerId: string): Promise<Receiver | undefined>
  /** Etkin yurt içi carilerin VKN/TCKN'leri; mükellef önbelleğini doldurmak için */
  taxIds(): Promise<string[]>
}

export interface SenderCompany {
  readonly name: string
  readonly taxNumber: string
  readonly taxOffice: string
  readonly address: string
  readonly phone: string
  readonly email: string
  readonly mersisNo: string
}
export interface References {
  company(): Promise<SenderCompany>
  /** Giden belgenin PDF'ine basılan logo */
  logo(): Promise<PrintDocument['issuer']['logo']>
  /** İstisna kodu → ad */
  exemptions(): Promise<ReadonlyMap<string, string>>
  /** Tevkifat kodu → ad ve yüzde */
  withholdings(): Promise<ReadonlyMap<string, { name: string; percent: number }>>
}
