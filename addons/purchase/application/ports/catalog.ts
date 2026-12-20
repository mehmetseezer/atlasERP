/**
 * Satın almanın diğer modüllerden okudukları (Mimari Kitapçık 4.4). Uygulamaları
 * infrastructure/adapters/ içindedir: tedarikçiler (contacts), ürün (product), vergi, kur, ortak
 * listeler ve onay motoru (base).
 */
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
  readonly people: ReadonlyArray<{ id: string; name: string; isPrimary: boolean }>
}

export interface Partners {
  /** Kayıt kuralı cariler modülünde uygulanır: görme yetkisi yoksa hata döner. */
  get(id: string): Promise<SupplierRef | undefined>
  suppliers(): Promise<Array<{ id: string; code: string; name: string }>>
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
}

/** stock (opsiyonel): depolar. Mal kabul komutları ikinci dilimde eklenir. */
export interface Warehouses {
  list(): Promise<Array<{ id: string; code: string; name: string }>>
}

/** Opsiyonel modüllerin varlığı (boot'ta bağlanır). */
export interface Modules {
  has(id: 'stock' | 'finance'): boolean
}
