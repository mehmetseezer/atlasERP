/** Gelen belgenin dönüştürüldüğü ve e-İrsaliyenin okunduğu modüller; uygulamaları infrastructure/adapters/ içindedir. */
import type { DocumentPartyDto } from '../../contracts/index.ts'

export interface InboxPartner {
  readonly id: string
  readonly name: string
}
export interface InboxPartners {
  /** VKN ya da TCKN ile */
  find(taxId: string): Promise<InboxPartner | undefined>
  /** Belgedeki bilgilerle tedarikçi kartı ve fatura adresi açar; vergi dairesi eşleşmezse DomainError */
  create(party: DocumentPartyDto): Promise<InboxPartner>
}

export interface TargetRecord {
  readonly id: string
  readonly number: string
}
export interface BillLine {
  readonly variantId?: string
  readonly description: string
  readonly qty: string
  readonly uomCode?: string
  readonly unitPrice: string
  readonly discount?: string
  readonly taxIds: readonly string[]
  readonly withholdingCode?: string
  readonly exemptionCode?: string
}
export interface Bills {
  /** Silinmiş ya da iptal edilmişse undefined */
  find(id: string): Promise<TargetRecord | undefined>
  /** Bağlanabilecek faturalar: taslaklar ve aynı belge numarasıyla girilmiş olanlar */
  linkable(partnerId: string, documentNo: string): Promise<ReadonlyArray<{ readonly id: string; readonly label: string; readonly supplierNo: string }>>
  create(input: {
    readonly inboxId: string
    readonly partnerId: string
    readonly supplierInvoiceNo: string
    readonly invoiceDate: string
    readonly currencyCode: string
    readonly notes: string
    readonly lines: readonly BillLine[]
    readonly idempotencyKey: string
  }): Promise<TargetRecord & { readonly payable: string }>
}

/** Stok modülü kuruluysa kullanılır */
export interface DespatchSource {
  readonly id: string
  readonly number: string
  readonly type: string
  readonly status: string
  readonly partnerId: string | null
  readonly doneDate: string
  /** Sevki açan belge: `sales.order`, `pos.receipt` */
  readonly sourceType: string
  readonly sourceNo: string
  readonly deliveryAddress: string
  readonly notes: string
  readonly plate: string
  readonly trailer: string
  readonly driver: { readonly name: string; readonly nationalId: string }
  readonly carrier: { readonly name: string; readonly taxId: string }
  readonly lines: ReadonlyArray<{ readonly name: string; readonly code: string; readonly qty: string; readonly uomCode: string }>
}
export interface StockDocuments {
  installed(): boolean
  despatch(transferId: string): Promise<DespatchSource | undefined>
  receipt(id: string): Promise<TargetRecord | undefined>
  openReceipts(partnerId: string): Promise<ReadonlyArray<{ readonly id: string; readonly label: string }>>
  createReceipt(input: {
    readonly inboxId: string
    readonly documentNo: string
    readonly partnerId: string
    readonly date: string
    readonly lines: ReadonlyArray<{ readonly lineNo: string; readonly variantId: string; readonly qty: string; readonly uomCode?: string }>
  }): Promise<TargetRecord | undefined>
}

export interface CatalogProduct {
  readonly id: string
  readonly code: string
  readonly name: string
}
/** Ürün modülü kuruluysa kullanılır; değilse liste boştur */
export interface Catalog {
  products(): Promise<readonly CatalogProduct[]>
  byBarcode(barcode: string): Promise<string | undefined>
}
export interface PurchaseTax {
  readonly id: string
  readonly gibCode: string
  readonly rate: { readonly numerator: number; readonly denominator: number }
}
/** base: alış vergileri, birimler ve kullanıcılar */
export interface InboxReferences {
  taxes(date: string): Promise<readonly PurchaseTax[]>
  units(): Promise<ReadonlySet<string>>
  users(): Promise<ReadonlyArray<{ readonly id: string; readonly name: string }>>
}
