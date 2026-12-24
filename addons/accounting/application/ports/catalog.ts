/** Muhasebenin diğer modüllerden okudukları (Mimari Kitapçık 4.4); uygulamaları infrastructure/adapters/ içindedir. */
export interface PartnerRef {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
}

export interface Partners {
  get(id: string): Promise<PartnerRef | undefined>
  /** Carileri görme izni yoksa boş döner. */
  list(): Promise<Array<{ id: string; code: string; name: string }>>
}

export interface References {
  /** 1 birimin TL karşılığı (6 ondalık); kur yoksa undefined. */
  rate(currencyCode: string, date: string): Promise<string | undefined>
  currencies(): Promise<string[]>
}
