/** Muhasebenin diğer modüllerden okudukları (Mimari Kitapçık 4.4); uygulamaları infrastructure/adapters/ içindedir. */
export interface PartnerRef {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly countryCode: string
  readonly roles: readonly string[]
  readonly groupId: string | null
}

/** Üstü olan kayıt: cari grubu, ürün kategorisi */
export interface TreeNode {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
}

export interface Partners {
  get(id: string): Promise<PartnerRef | undefined>
  /** Carileri görme izni yoksa boş döner. */
  list(): Promise<Array<{ id: string; code: string; name: string }>>
  groups(): Promise<TreeNode[]>
}

export interface References {
  /** 1 birimin TL karşılığı (6 ondalık); kur yoksa undefined. */
  rate(currencyCode: string, date: string): Promise<string | undefined>
  currencies(): Promise<string[]>
  taxes(): Promise<Array<{ id: string; name: string }>>
  users(): Promise<Array<{ id: string; name: string }>>
}

export interface ProductRef {
  readonly categoryId: string | null
  readonly isService: boolean
}

/** Ürün modülü kurulu değilse iki sorgu da boş döner. */
export interface Products {
  find(variantId: string): Promise<ProductRef | undefined>
  categories(): Promise<TreeNode[]>
}

/** base onay motoru; eşleşen kural yoksa undefined. */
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
