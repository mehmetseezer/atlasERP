/** Stokun dışarıdan okuduğu bilgiler: ürün (product) ve şirket para birimi (base). */
export interface StockProduct {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly type: 'stockable' | 'consumable' | 'service'
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
}

export interface Catalog {
  /** Bulunamazsa undefined */
  product(variantId: string): Promise<StockProduct | undefined>
  /** Etkin stoklu ürünler (en çok 100) */
  find(search?: string): Promise<StockProduct[]>
  /** Ürüne özel çevrim dahil birim çevrimi; sonuç hedef birimin basamağına yuvarlanır. */
  convert(variantId: string, qty: string, from: string, to: string): Promise<string>
  currencyCode(): Promise<string>
}
