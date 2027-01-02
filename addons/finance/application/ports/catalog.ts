/**
 * Finansın diğer modüllerden okudukları (Mimari Kitapçık 4.4). Uygulamaları
 * infrastructure/adapters/ içindedir: cariler (contacts), ürün (product, opsiyonel), vergi, kur,
 * ödeme koşulu ve onay motoru (base).
 */
import type { PrintDocument } from '@atlas/sdk'

type Rate = { readonly numerator: number; readonly denominator: number }

export interface PartnerRef {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly roles: readonly string[]
  readonly currencyCode: string | null
  readonly paymentTermCustomerId: string | null
  readonly paymentTermSupplierId: string | null
  readonly isDesignatedBuyer: boolean
  readonly salesRepUserId: string | null
  readonly riskStatus: string
  readonly email: string
  readonly phone: string
  /** Tanımsızsa null */
  readonly creditLimit: string | null
  readonly creditLimitCurrency: string | null
  /** Borç konuşulacak kişi: muhasebe, yoksa birincil ilgili */
  readonly accountant: { readonly name: string; readonly email: string; readonly phone: string } | null
  readonly taxProfile: Readonly<Record<string, unknown>>
  /** Kartta türü "fatura" olan adres var mı */
  readonly hasInvoiceAddress: boolean
  readonly invoiceAddress: Readonly<Record<string, unknown>>
}

/** `ids` ya da adı/kodu ile başlayan cariler */
export interface NameFilter {
  readonly ids?: readonly string[]
  readonly name?: string
  readonly code?: string
}

export interface Partners {
  /** Kayıt kuralı cariler modülünde uygulanır: görme yetkisi yoksa hata döner. */
  get(id: string): Promise<PartnerRef | undefined>
  list(role?: 'customer' | 'supplier'): Promise<Array<{ id: string; code: string; name: string }>>
  names(filter: NameFilter): Promise<Array<{ id: string; code: string; name: string }>>
  /** Carilerin banka hesapları; görme yetkisi olmayan cariler gelmez */
  /** Telefonlar (kart bilgisi); görme yetkisi olmayan cariler gelmez */
  phones(): Promise<ReadonlyMap<string, string>>
  bankAccounts(ids?: readonly string[]): Promise<Array<{ partnerId: string; iban: string; currencyCode: string; isDefault: boolean }>>
  /** Cariyi bloke eder (karşılıksız evrak ayarı); izin cariler modülünde denetlenir. */
  block(id: string, reason: string): Promise<void>
}

export interface Products {
  variants(): Promise<Array<{ id: string; code: string; name: string }>>
  /** Satış yönü: birim, satış vergileri ve (belirlenmiş alıcı için) tevkifat kodu */
  sellable(
    variantId: string,
    date: string
  ): Promise<{ uomCode: string; taxIds: readonly string[]; withholdingCode: string }>
  purchasable(variantId: string): Promise<{ uomCode: string; taxIds: readonly string[] }>
  units(): Promise<Array<{ code: string; name: string }>>
}

export interface ResolvedTax {
  readonly id: string
  readonly type: string
  readonly name: string
  readonly gibCode: string
  readonly rate: Rate
  readonly rateText: string
}

export interface References {
  /** Belge tarihinde geçerli vergiler (oran geçmişi ve yön uyumu base'de denetlenir). */
  taxes(taxIds: readonly string[], date: string, direction: 'sale' | 'purchase'): Promise<ResolvedTax[]>
  allTaxes(): Promise<Array<{ id: string; name: string; type: string; scope: string }>>
  withholdings(): Promise<Array<{ code: string; name: string; rate: Rate }>>
  /** Kısmi tevkifatın alt sınırı (KDV dahil, TRY); tanımsızsa uygulanmaz */
  withholdingLimit(date: string): Promise<string | undefined>
  exemptions(): Promise<Array<{ code: string; name: string }>>
  /** 1 birimin TL karşılığı (6 ondalık); kur yoksa undefined. */
  rate(currencyCode: string, date: string): Promise<string | undefined>
  currencies(): Promise<string[]>
  /** Belge başlığı ve ödeme talimatı için şirket kartı */
  company(): Promise<{ name: string; address: string; taxNumber: string; taxOffice: string; phone: string; email: string; logoUrl: string }>
  /** Şirket logosu; yüklenmemişse undefined */
  logo(): Promise<PrintDocument['issuer']['logo']>
  banks(): Promise<Array<{ id: string; name: string }>>
  /** Şirketin etkin kullanıcıları (kasa sorumlusu seçimi) */
  users(): Promise<Array<{ id: string; name: string }>>
  paymentTerms(): Promise<Array<{ id: string; name: string }>>
  /** Tutarı ödeme koşuluna göre vadelere böler; toplam tutara eşittir. */
  schedule(
    termId: string,
    date: string,
    amount: string,
    currency: string
  ): Promise<Array<{ dueDate: string; amount: string }>>
}

/** base onay motoru. */
export interface Approvals {
  request(input: {
    documentType: string
    documentId: string
    documentNo: string
    title: string
    amount: string
    currency: string
    link: string
  }): Promise<{ id: string; no: string } | undefined>
}

export interface Modules {
  has(id: 'product'): boolean
}
