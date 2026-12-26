/** Stokun dışarıdan okuduğu bilgiler: ürün (product) ve şirket para birimi (base). */
import type { StockLetterheadDto } from '../../contracts/index.ts'
export interface StockProduct {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly type: 'stockable' | 'consumable' | 'service'
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly canBeManufactured: boolean
}

export interface Catalog {
  /** Bulunamazsa undefined */
  product(variantId: string): Promise<StockProduct | undefined>
  /** Barkodun ürünü ve ambalaj miktarı (`uomCode` biriminde); tanımsızsa undefined */
  byBarcode(barcode: string): Promise<{ readonly product: StockProduct; readonly uomCode: string; readonly qty: string } | undefined>
  /** Etkin stoklu ürünler (en çok 100) */
  find(search?: string): Promise<StockProduct[]>
  /** Ürüne özel çevrim dahil birim çevrimi; sonuç hedef birimin basamağına yuvarlanır. */
  convert(variantId: string, qty: string, from: string, to: string): Promise<string>
  currencyCode(): Promise<string>
  /** Şirketin etkin kullanıcıları (bildirim alıcısı seçmek için) */
  users(): Promise<Array<{ readonly id: string; readonly name: string }>>
  /** Yazdırma anteti için şirket kartı */
  company(): Promise<StockLetterheadDto>
}
