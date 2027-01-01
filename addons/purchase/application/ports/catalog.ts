/**
 * Satın almanın diğer modüllerden okudukları (Mimari Kitapçık 4.4). Uygulamaları
 * infrastructure/adapters/ içindedir: tedarikçiler (contacts), ürün (product), vergi, kur, ortak
 * listeler ve onay motoru (base).
 */
import type { PrintDocument } from '@atlas/sdk'

type Rate = { readonly numerator: number; readonly denominator: number }

export interface SupplierRef {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly isSupplier: boolean
  readonly countryCode: string
  readonly currencyCode: string | null
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly riskStatus: 'normal' | 'watch' | 'blocked'
  readonly email: string
  readonly taxNumber: string
  readonly address: string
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
  get(id: string): Promise<SupplierRef | undefined>
  suppliers(filter?: NameFilter): Promise<Array<{ id: string; code: string; name: string }>>
}

export interface PurchasableRef {
  readonly purchasable: boolean
  readonly reason: string
  readonly purchaseUomCode: string
  readonly purchaseTaxIds: readonly string[]
}

export interface Products {
  variants(): Promise<Array<{ id: string; code: string; name: string }>>
  purchasable(variantId: string): Promise<PurchasableRef>
  units(): Promise<Array<{ code: string; name: string }>>
  /** Miktarı ürünün başka birimine çevirir; çevrim yoksa `undefined`. */
  convert(variantId: string, quantity: string, from: string, to: string): Promise<string | undefined>
}

export interface References {
  /** Belge tarihinde geçerli alış vergileri (oran geçmişi çözülür). */
  taxes(taxIds: readonly string[], date: string): Promise<Array<{ id: string; type: string; rate: Rate }>>
  withholdings(): Promise<Array<{ code: string; name: string; rate: Rate }>>
  /** 1 birimin TL karşılığı (6 ondalık); kur yoksa undefined. */
  rate(currencyCode: string, date: string): Promise<string | undefined>
  currencies(): Promise<string[]>
  paymentTerms(): Promise<Array<{ id: string; name: string }>>
  incoterms(): Promise<Array<{ code: string; name: string }>>
  users(): Promise<Array<{ id: string; name: string }>>
  /** Belge çıktısının gönderen bilgileri */
  company(): Promise<CompanyRef>
  /** PDF antetine basılan logo */
  logo(): Promise<PrintDocument['issuer']['logo']>
}

export interface CompanyRef {
  readonly legalName: string
  readonly tradeName: string
  readonly address: string
  readonly phone: string
  readonly email: string
  readonly taxOffice: string
  readonly taxNumber: string
  readonly mersisNo: string
}

export interface ReceiptOrderRef {
  readonly id: string
  readonly number: string
  readonly status: string
  readonly isReturn: boolean
  readonly scheduledDate: string
  /** Tamamlanmadıysa boş */
  readonly doneDate: string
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
  }): Promise<{ id: string; no: string } | undefined>
  /** İptal edilen belgenin açık talebini kapatır. */
  cancel(input: { requestId: string; documentId: string; comment: string }): Promise<void>
}

/** stock (opsiyonel): depolar, mal kabul ve tedarikçiye iade emirleri (Modül Kitapçığı 15.3). */
export interface Warehouses {
  list(): Promise<Array<{ id: string; code: string; name: string; address: string }>>
  /** Mal kabul emri açar; stoklu olmayan satırların kimliklerini döner (bunlar kabul edilmiş sayılır). */
  receive(input: {
    orderId: string
    orderNo: string
    supplierId: string
    warehouseId: string | null
    date: string
    /** Gelmeyen miktar için: yalnızca açık emir varsa o döner */
    remainder?: boolean
    lines: ReadonlyArray<{ lineId: string; variantId: string; qty: string; uomCode: string; unitCost: string }>
  }): Promise<{ transferNo: string | null; skippedLineIds: readonly string[]; existing: boolean }>
  /** Kaynağın açık emirlerini iptal eder; iptal edilen emir sayısı döner. */
  cancel(sourceType: 'purchase.order' | 'purchase.return', sourceId: string): Promise<number>
  /** Siparişin kabul ve iade emirleri; görme yetkisi yoksa `undefined`. */
  receipts(orderId: string): Promise<readonly ReceiptOrderRef[] | undefined>
  /** Açık mal kabul emirlerinin gününü değiştirir; değişen emir sayısı döner. */
  reschedule(orderId: string, date: string): Promise<number>
  /** Serbest ve yoldaki miktar, istenen birimde; ürün stoklanmıyorsa ya da görülemiyorsa `undefined`. */
  availability(input: { variantId: string; uomCode: string; warehouseId: string | null }): Promise<{ available: string; incoming: string } | undefined>
  /** Onaylanan iade için tedarikçiye sevk emri. */
  returnToSupplier(input: {
    returnId: string
    returnNo: string
    supplierId: string
    warehouseId: string | null
    fromQuarantine: boolean
    date: string
    lines: ReadonlyArray<{ lineId: string; variantId: string; qty: string; uomCode: string }>
  }): Promise<string | null>
  /** İadenin fiilen çıkan miktarı, iade satırına göre (satırın biriminde). */
  returnShipped(returnId: string): Promise<ReadonlyMap<string, string>>
  /**
   * Fatura fiyatı ya da kuru siparişten farklıysa: siparişin tamamlanmış kabullerinde satırın birim maliyeti (yerel para,
   * kabul emrine verilen birimde) düzeltilir. Tamamlanmış kabul yoksa `undefined`.
   */
  adjustCost(input: {
    orderId: string
    lineId: string
    unitCost: string
    /** Farkın sayılacağı eski birim maliyet; boşsa satırın kabul maliyeti */
    fromCost?: string
    /** Faturanın kapsadığı miktar ve ondan önce faturalanmış miktar (sipariş biriminde) */
    qty: string
    skipQty: string
    reason: string
  }): Promise<{ adjusted: number; inventoryValue: string; varianceValue: string } | undefined>
  /** İthalat dosyasındaki masraf payını kabul edilmiş malın stok maliyetine ekler; eksi tutar geri alır. */
  addCost(input: {
    documentNo: string
    lines: ReadonlyArray<{ orderId: string; orderNo: string; lineId: string; qty: string; skipQty: string; amount: string }>
  }): Promise<{ inventoryValue: string; varianceValue: string }>
}

/** Kaynak siparişten açılmış fatura (finance). */
export interface SourceInvoiceRef {
  readonly id: string
  /** Taslakta boş */
  readonly number: string
  readonly status: 'draft' | 'pending_approval' | 'posted' | 'cancelled'
}

export interface OrderBillRef extends SourceInvoiceRef {
  readonly isReturn: boolean
  readonly date: string
  readonly dueDate: string
  readonly currencyCode: string
  readonly payable: string
  /** Kesinleşmiş faturanın ödenmemiş kısmı */
  readonly residual: string
}

export interface BillDraftRequest {
  readonly orderId: string
  readonly partnerId: string
  readonly currencyCode: string
  readonly paymentTermId: string | null
  readonly notes: string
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

/** finance (opsiyonel): siparişten açılan alış faturaları (15.3). Yalnızca finance kuruluyken çağrılır. */
/** Siparişe bağlı olmayan kesinleşmiş alış ya da iade faturası */
export interface UnorderedBill {
  readonly partnerId: string
  readonly partnerName: string
  readonly isReturn: boolean
  /** KDV dahil, yerel para */
  readonly totalLocal: string
}

export interface Bills {
  /** Dönemin siparişten açılmamış kesinleşmiş faturaları (navlun, hizmet, gider); görme yetkisi yoksa null. */
  unordered(from: string, to: string): Promise<readonly UnorderedBill[] | null>
  /** Bu siparişten açılmış faturalar (taslak ve iptal dahil). */
  billsOf(orderId: string): Promise<readonly SourceInvoiceRef[]>
  /** Siparişin alış ve iade faturaları; görme yetkisi yoksa null. */
  orderBills(orderId: string): Promise<readonly OrderBillRef[] | null>
  /** Cari özeti (TRY, borç − alacak): tedarikçiye borç eksidir. Görme yetkisi yoksa null. */
  balance(supplierId: string): Promise<{ balance: string; overdue: string } | null>
  /** Faturanın bu siparişe bağlı satırları (sipariş satırı × miktar). */
  billQtys(invoiceId: string, orderId: string): Promise<ReadonlyArray<{ lineId: string; qty: string }>>
  /** Taslak açar; komut çağıranın transaction'ına katılır. */
  draftBill(input: BillDraftRequest): Promise<{ id: string }>
  /** İadeden açılmış iade faturaları ve yenisinin açılıp açılamayacağı. */
  returnInvoices(
    input: ReturnInvoiceRequest
  ): Promise<{ invoices: ReadonlyArray<SourceInvoiceRef & { readonly invoiceDate: string }>; canCreate: boolean }>
  /** İade taslaklarını açar; açık taslak varsa onu döner. Komut çağıranın transaction'ına katılır. */
  draftReturnInvoices(
    input: ReturnInvoiceRequest & { readonly notes: string }
  ): Promise<{ invoiceIds: readonly string[]; created: boolean }>
}

/** Opsiyonel modüllerin varlığı (boot'ta bağlanır). */
export interface Modules {
  has(id: 'stock' | 'finance'): boolean
}
