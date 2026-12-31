/** Kuralların başka modüllerden beklediği işler; infrastructure/adapters/services.ts bağlar. */
import type { QualityTables } from './tables.ts'

export interface Choice {
  readonly value: string
  readonly label: string
}
export interface StockGoods {
  readonly variantId: string
  readonly warehouseId: string
  readonly date: string
  readonly qty: string
  readonly lots?: ReadonlyArray<{ readonly code: string; readonly qty: string }>
}
/** Karantina hareketini isteyen belge */
export interface GoodsSource {
  readonly type: 'quality.inspection' | 'quality.ncr'
  readonly id: string
  readonly no: string
}
export type GoodsStep = 'hold' | 'release' | 'scrap'
export interface ProductFacts {
  readonly templateId: string
  readonly categoryId: string | null
  readonly tracking: string
}
export interface Letterhead {
  readonly name: string
  readonly address: string
  /** Logo yoksa boş */
  readonly logoUrl: string
  readonly facts: ReadonlyArray<{ readonly label: string; readonly value: string }>
}
export interface QualityServices {
  /** Çıktının anteti; şirket kartından */
  letterhead(): Promise<Letterhead>
  /** stock kurulu değilse undefined */
  stock(): { move(step: GoodsStep, source: GoodsSource, goods: StockGoods): Promise<{ readonly value?: string }>; warehouses(): Promise<Choice[]> } | undefined
  /** manufacturing kurulu değilse undefined */
  workcenters(): { list(): Promise<Choice[]> } | undefined
  product(variantId: string): Promise<ProductFacts>
  /** Kategori ve üstleri, en yakın önce */
  categories(categoryId: string | null): Promise<string[]>
}
export interface QualityDeps {
  readonly t: QualityTables
  readonly s: QualityServices
}
