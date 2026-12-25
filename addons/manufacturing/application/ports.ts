/** Üretimin başka modüllerden istedikleri; infrastructure/adapters/ bağlar. */
import type { Holidays } from '../domain/schedule.ts'
import type { ManufacturingTables } from './tables.ts'

export interface ProductInfo {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly type: 'stockable' | 'consumable' | 'service'
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly canBeManufactured: boolean
  readonly canBePurchased: boolean
}
export interface Products {
  /** Ürün yoksa undefined */
  find(variantId: string): Promise<ProductInfo | undefined>
  /** Barkod tanımsızsa undefined */
  findByBarcode(barcode: string): Promise<ProductInfo | undefined>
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
export interface PlanningFlow {
  readonly variantId: string
  readonly warehouseId: string
  readonly direction: 'in' | 'out'
  readonly qty: string
  /** '' olabilir */
  readonly date: string
  readonly kind: 'transfer' | 'expected' | 'reservation'
  readonly source: SourceDocument
}
export interface PlanningData {
  readonly onHand: ReadonlyArray<{ readonly variantId: string; readonly warehouseId: string; readonly qty: string }>
  readonly flows: readonly PlanningFlow[]
  readonly shippedThisMonth: ReadonlyArray<{ readonly variantId: string; readonly warehouseId: string; readonly qty: string }>
  readonly leadDays: ReadonlyArray<{ readonly variantId: string; readonly days: number }>
}
export interface ServiceRate {
  readonly partnerId: string
  readonly variantId: string
  readonly qty: string
}
export interface Stock {
  /** Satır kimliği → rezerve edilen miktar */
  reserve(order: SourceDocument, warehouseId: string, lines: readonly StockLine[]): Promise<ReadonlyMap<string, string>>
  release(order: SourceDocument): Promise<void>
  /** Satır kimliği → çıkan malın maliyeti (ölçek 2) */
  consume(order: SourceDocument, warehouseId: string, date: string, lines: readonly StockLine[], subcontractorId?: string): Promise<ReadonlyMap<string, string>>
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
  /** Eldeki miktar ile tarihli talep ve arz */
  planning(): Promise<PlanningData>
  /** Kabul edilen satın alma ihtiyacını ikmal önerisi olarak yayımlar */
  replenish(source: SourceDocument, warehouseId: string, line: { readonly variantId: string; readonly qty: string; readonly neededBy: string }): Promise<void>
  /** Fasoncu lokasyonuna sevk emri; satırların `reservedFor` rezervasyonu emre geçer */
  ship(input: {
    readonly source: SourceDocument
    readonly reservedFor: SourceDocument
    readonly warehouseId: string
    readonly partner: { readonly id: string; readonly code: string; readonly name: string }
    readonly date: string
    readonly lines: readonly StockLine[]
  }): Promise<{ readonly transferNo: string; readonly status: 'ready' | 'waiting' }>
  /** Doğrulanmamış sevk emirlerini iptal eder */
  cancelShipments(source: SourceDocument): Promise<void>
  takeBack(input: { readonly source: SourceDocument; readonly warehouseId: string; readonly partnerId: string; readonly date: string; readonly lines: readonly StockLine[] }): Promise<void>
  /** Satır kimliği → sevk emrindeki ve (iadeler düşülmüş) sevk edilmiş miktar */
  subcontractMaterials(source: SourceDocument): Promise<ReadonlyMap<string, { readonly shipping: string; readonly delivered: string }>>
  requestService(input: {
    readonly source: SourceDocument
    readonly warehouseId: string
    readonly partnerId: string
    readonly serviceVariantId: string
    readonly qty: string
    readonly qtyReceived: string
    readonly neededBy?: string
    readonly cancelled: boolean
  }): Promise<void>
  /** Fason hizmet siparişleri ve liste fiyatları; satın alma kurulu değilse boş */
  services(operationIds: readonly string[], rates: readonly ServiceRate[]): Promise<{
    readonly orders: ReadonlyArray<{ readonly sourceId: string; readonly orderNo: string; readonly unitCost: string }>
    readonly rates: ReadonlyArray<{ readonly partnerId: string; readonly variantId: string; readonly unitCost: string }>
  }>
  /** Kaynak belgenin açık sevk emirlerindeki satırlar */
  demand(source: SourceDocument): Promise<readonly Demand[]>
}

export interface Partners {
  /** Cari yoksa undefined */
  find(id: string): Promise<{ readonly id: string; readonly code: string; readonly name: string; readonly isSupplier: boolean } | undefined>
}

export interface Calendar {
  /** `known: false` ise tatil bilgisi okunamadı */
  holidays(): Promise<{ readonly known: boolean; readonly days: Holidays }>
}

export interface ProductionDeps {
  readonly t: ManufacturingTables
  readonly products: Products
  readonly stock: Stock
  readonly calendar: Calendar
  readonly partners: Partners
}
