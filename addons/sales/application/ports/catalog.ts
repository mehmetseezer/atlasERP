/**
 * Satışın diğer modüllerden okudukları (Bölüm 4.4). Uygulamaları infrastructure/adapters/ içindedir:
 * cariler (contacts), ürün ve fiyat (product), vergi, kur ve ortak listeler (base).
 */
import type { PrintDocument } from '@atlas/sdk'
import type { LetterheadDto, OrderDeliveryDto, OrderInvoiceDto } from '../../contracts/index.ts'
type Rate = { readonly numerator: number; readonly denominator: number }

export interface CustomerRef {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  /** Müşteri ya da potansiyel müşteri */
  readonly isCustomer: boolean
  readonly countryCode: string
  readonly currencyCode: string | null
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly salesRepUserId: string | null
  /** Cari grubu */
  readonly groupId: string | null
  readonly email: string
  readonly taxNumber: string
  /** Türkiye'deki potansiyel müşterinin vergi kimliği girilmemiş (contacts kural 2) */
  readonly taxIdMissing: boolean
  readonly riskStatus: string
  readonly creditLimit: string | null
  readonly creditLimitCurrency: string | null
  readonly isDesignatedBuyer: boolean
  readonly addresses: ReadonlyArray<{ id: string; type: string; text: string; isDefault: boolean }>
  readonly people: ReadonlyArray<{ id: string; name: string; isPrimary: boolean; email: string }>
}

/** `ids` ya da adı/kodu ile başlayan cariler; verilmezse etkin carilerin tümü */
export interface NameFilter {
  readonly ids?: readonly string[]
  readonly name?: string
  readonly code?: string
}

export interface Partners {
  /** Kayıt kuralı cariler modülünde uygulanır: görme yetkisi yoksa hata döner. */
  get(id: string): Promise<CustomerRef | undefined>
  customers(filter?: NameFilter): Promise<Array<{ id: string; code: string; name: string }>>
  /** Risk bildirimlerini alan finans kullanıcıları (cari ayarları). */
  financeUsers(): Promise<string[]>
}

export interface SellableRef {
  readonly sellable: boolean
  readonly reason: string
  readonly saleUomCode: string
  readonly saleTaxIds: readonly string[]
  readonly withholdingCode: string
}

export interface PriceRef {
  readonly found: boolean
  readonly price: string
  /** Listenin para birimi; belgeninkinden farklı olabilir */
  readonly currencyCode: string
  readonly includesTax: boolean
  readonly pricelistId: string | null
}

export interface Products {
  variants(): Promise<Array<{ id: string; code: string; name: string }>>
  sellable(variantId: string, date: string): Promise<SellableRef>
  price(input: {
    variantId: string
    qty: string
    uom: string
    date: string
    currency: string
    pricelistId?: string
  }): Promise<PriceRef>
  pricelists(): Promise<Array<{ id: string; code: string; name: string; currencyCode: string }>>
  units(): Promise<Array<{ code: string; name: string }>>
  /** Ürünün kategorisi ve üst kategorileri; kategorisizse boş */
  categoryIds(variantId: string): Promise<readonly string[]>
}

export interface References {
  /** Belge tarihinde geçerli satış vergileri (oran geçmişi çözülür). */
  taxes(taxIds: readonly string[], date: string): Promise<Array<{ id: string; type: string; rate: Rate }>>
  withholdingRate(code: string): Promise<Rate | undefined>
  /** Kısmi tevkifatın alt sınırı (KDV dahil, TRY); tanımsızsa uygulanmaz */
  withholdingLimit(date: string): Promise<string | undefined>
  /** 1 birimin TL karşılığı (6 ondalık); kur yoksa undefined. */
  rate(currencyCode: string, date: string): Promise<string | undefined>
  currencies(): Promise<string[]>
  paymentTerms(): Promise<Array<{ id: string; name: string }>>
  incoterms(): Promise<Array<{ code: string; name: string }>>
  users(): Promise<Array<{ id: string; name: string }>>
  /** Yazdırma anteti için şirket kartı */
  company(): Promise<LetterheadDto>
  /** PDF antetine basılan logo */
  logo(): Promise<PrintDocument['issuer']['logo']>
}

/** base onay motoru (Modül Kitapçığı 5.3). */
export interface Approvals {
  /** Eşleşen kural yoksa `undefined`; varsa açılan talebin kimliği ve numarası. */
  request(input: {
    documentType: string
    documentId: string
    documentNo: string
    title: string
    amount: string
    currency: string
    link: string
    /** Yalnızca olay tüketicisinden açılan talepte: talep sahibi */
    requestedBy?: string
  }): Promise<{ id: string; no: string } | undefined>
  /** İptal edilen belgenin açık talebini kapatır. */
  cancel(input: { requestId: string; documentId: string; comment: string }): Promise<void>
}

/** Kaynak siparişten açılmış fatura (finance). */
export interface SourceInvoiceRef {
  readonly id: string
  /** Taslakta boş */
  readonly number: string
  readonly status: 'draft' | 'pending_approval' | 'posted' | 'cancelled'
}

export interface InvoiceDraftRequest {
  readonly orderId: string
  readonly partnerId: string
  readonly currencyCode: string
  readonly paymentTermId: string | null
  readonly notes: string
  readonly dispatchRefs: ReadonlyArray<{ readonly no: string; readonly date: string }>
  readonly idempotencyKey: string
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string
    readonly description: string
    readonly qty: string
    readonly uomCode: string
    readonly unitPrice: string
    /** Yüzde metni: "14.5" */
    readonly discount: string
    readonly taxIds: readonly string[]
    readonly withholdingCode: string
    readonly exemptionCode: string
  }>
}

/** Onaylı iadenin finance'a sorulan ya da faturalanan hali. */
export interface ReturnInvoiceRequest {
  readonly returnId: string
  readonly orderId: string
  readonly lines: ReadonlyArray<{
    /** Sipariş satırı */
    readonly lineId: string
    readonly qty: string
    /** Satırın faturası beklenen onaylı iadelerinin toplamı (bu iade dahil) */
    readonly returnedQty: string
    readonly uomCode: string
  }>
}

/** finance (opsiyonel): cari bakiyesi ve siparişten açılan satış faturaları. */
export interface Finance {
  /** finance kurulu değilse `null`: kredi kontrolü yalnızca açık siparişlerle yapılır. */
  partnerBalance(customerId: string): Promise<string | null>
  /** Satışçının özeti; finance kurulu değilse ya da kullanıcı bakiyeyi göremiyorsa `null`. */
  balanceSummary(customerId: string): Promise<{ exposure: string; overdue: string } | null>
  /** Siparişin faturaları ödeme durumuyla; finance kurulu değilse ya da faturalar görülemiyorsa `null`. */
  orderInvoices(orderId: string): Promise<readonly OrderInvoiceDto[] | null>
  // Aşağıdakiler yalnızca `modules.has('finance')` iken çağrılır.
  /** Bu siparişten açılmış faturalar (taslak ve iptal dahil). */
  invoicesOf(orderId: string): Promise<readonly SourceInvoiceRef[]>
  /** Faturanın bu siparişe bağlı satırları (sipariş satırı × miktar). */
  invoiceQtys(invoiceId: string, orderId: string): Promise<ReadonlyArray<{ lineId: string; qty: string }>>
  /** Taslak açar; komut çağıranın transaction'ına katılır. */
  draftInvoice(input: InvoiceDraftRequest): Promise<{ id: string }>
  /** İadeden açılmış iade faturaları ve yenisinin açılıp açılamayacağı. */
  returnInvoices(
    input: ReturnInvoiceRequest
  ): Promise<{ invoices: ReadonlyArray<SourceInvoiceRef & { readonly invoiceDate: string }>; canCreate: boolean }>
  /** İade taslaklarını açar; açık taslak varsa onu döner. Komut çağıranın transaction'ına katılır. */
  draftReturnInvoices(
    input: ReturnInvoiceRequest & { readonly notes: string }
  ): Promise<{ invoiceIds: readonly string[]; created: boolean }>
}

/** Ürün maliyeti: stok kuruluysa ortalama birim maliyet, yoksa üründeki standart maliyet. */
export interface Costs {
  /** Verilen miktarın toplam maliyeti (yerel para birimi); maliyet bilinmiyor ya da okuma izni yoksa undefined. */
  total(input: { variantId: string; qty: string; uomCode: string }): Promise<string | undefined>
}

/** Opsiyonel modüllerin varlığı (boot'ta bağlanır). */
export interface Modules {
  has(id: 'stock' | 'finance'): boolean
}

/** stock (opsiyonel): sevk ve iade girişi emirleri (Modül Kitapçığı sales, "Bağımlılıklar"). */
export interface StockOrders {
  /** Etkin depolar; kullanıcı depoları göremiyorsa `undefined`. */
  warehouses(): Promise<ReadonlyArray<{ id: string; code: string; name: string }> | undefined>
  /** Sevk emri açar; stoklu olmayan satırların kimliklerini döner (bunlar sevk edilmiş sayılır). */
  deliver(input: {
    orderId: string
    orderNo: string
    customerId: string
    date: string
    /** Boşsa ana depo */
    warehouseId: string | null
    /** Kalan miktar için yeni emir (önceki emir iptal edilmişse) */
    remainder?: boolean
    lines: ReadonlyArray<{ lineId: string; variantId: string; qty: string; uomCode: string }>
  }): Promise<{ transferNo: string | null; skippedLineIds: readonly string[]; existing: boolean }>
  /** Siparişin açık sevk emri var mı; kullanıcı sevkleri göremiyorsa `undefined`. */
  hasOpenDelivery(orderId: string): Promise<boolean | undefined>
  /** Siparişin sevk belgeleri; kullanıcı sevkleri göremiyorsa `undefined`. */
  deliveries(orderId: string): Promise<readonly OrderDeliveryDto[] | undefined>
  /** Açık sevk emrinin planlanan tarihini değiştirir. */
  reschedule(orderId: string, date: string): Promise<number>
  /**
   * Serbest ve yoldaki stok, verilen birimde. Stok tutulmayan üründe, birim çevrilemiyorsa ya da stok görülemiyorsa
   * `undefined`.
   */
  availability(input: { variantId: string; uomCode: string; warehouseId: string | null }): Promise<{ available: string; incoming: string } | undefined>
  /** Siparişin açık sevk emirlerini iptal eder. */
  cancel(orderId: string): Promise<number>
  /** Onaylanan iade için müşteri iadesi girişi; hasarlı satırlar karantinaya. */
  receiveReturn(input: {
    returnId: string
    returnNo: string
    customerId: string
    date: string
    warehouseId: string | null
    lines: ReadonlyArray<{ lineId: string; variantId: string; qty: string; uomCode: string; damaged: boolean }>
  }): Promise<string | null>
}
