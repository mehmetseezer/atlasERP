/** Üretimin başka modüllerden istedikleri; infrastructure/adapters/ bağlar. */
import type { ManufacturingTables } from './tables.ts'

export interface ProductInfo {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly type: 'stockable' | 'consumable' | 'service'
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly canBeManufactured: boolean
}
export interface Products {
  /** Ürün yoksa undefined */
  find(variantId: string): Promise<ProductInfo | undefined>
  /** Birimin ondalık basamağı */
  decimals(uomCode: string): Promise<number>
  /** Birimler arası çevrim tanımlı değilse hata verir */
  convert(variantId: string, qty: string, from: string, to: string): Promise<string>
}

export interface SourceDocument {
  readonly type: string
  readonly id: string
  readonly no: string
}
export interface StockLine {
  readonly lineId: string
  readonly variantId: string
  readonly qty: string
}
export interface Demand {
  readonly lineId: string
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  readonly reserved: string
}
export interface Stock {
  /** Satır kimliği → rezerve edilen miktar */
  reserve(order: SourceDocument, warehouseId: string, lines: readonly StockLine[]): Promise<ReadonlyMap<string, string>>
  release(order: SourceDocument): Promise<void>
  /** Satır kimliği → çıkan malın maliyeti (ölçek 2) */
  consume(order: SourceDocument, warehouseId: string, date: string, lines: readonly StockLine[]): Promise<ReadonlyMap<string, string>>
  receive(input: {
    readonly order: SourceDocument
    readonly warehouseId: string
    readonly date: string
    readonly variantId: string
    readonly qty: string
    readonly unitCost: string
    readonly lots: ReadonlyArray<{ readonly code: string; readonly qty: string }>
    readonly reserveFor?: SourceDocument
  }): Promise<string>
  /** Girişlerin birim maliyetini gerçekleşene çeker */
  adjust(order: SourceDocument, unitCost: string): Promise<void>
  shortage(order: SourceDocument, warehouseId: string, lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }>): Promise<void>
  /** Ürün → güncel birim maliyet (ölçek 4) */
  costs(warehouseId: string, variantIds: readonly string[]): Promise<ReadonlyMap<string, string>>
  /** Kaynak belgenin açık sevk emirlerindeki satırlar */
  demand(source: SourceDocument): Promise<readonly Demand[]>
}

export interface ProductionDeps {
  readonly t: ManufacturingTables
  readonly products: Products
  readonly stock: Stock
}
