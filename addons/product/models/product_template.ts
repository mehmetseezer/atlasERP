import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type ProductType,
  type ProductStatus,
  type ProductTrackingType,
  getProductTypeMeta,
  getProductStatusMeta,
  getProductTrackingMeta,
} from '../constants.ts'
import ProductCategory from './product_category.ts'
import ProductVariant from './product_variant.ts'
import PricelistItem from './pricelist_item.ts'
import Uom from './uom.ts'
import ProductSupplierInfo from './product_supplier_info.ts'
import ProductBarcode from './product_barcode.ts'

export default class ProductTemplate extends BaseModel {
  static table = 'product_templates'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'internal_ref' })
  declare internalRef: string | null

  @column()
  declare description: string | null

  @column()
  declare price: number

  @column()
  declare cost: number

  @column({ columnName: 'category_id' })
  declare categoryId: number | null

  @column()
  declare status: ProductStatus

  @column()
  declare barcode: string | null

  @column({ columnName: 'can_be_sold' })
  declare canBeSold: boolean

  @column({ columnName: 'can_be_purchased' })
  declare canBePurchased: boolean

  @column()
  declare type: ProductType

  @column({ columnName: 'tracking_type' })
  declare trackingType: ProductTrackingType

  @column({ columnName: 'use_expiration_date' })
  declare useExpirationDate: boolean

  @column({ columnName: 'shelf_life_days' })
  declare shelfLifeDays: number

  @column({ columnName: 'alert_days' })
  declare alertDays: number

  @column({ columnName: 'removal_days' })
  declare removalDays: number

  @column({ columnName: 'uom_id' })
  declare uomId: number | null

  @column({ columnName: 'purchase_uom_id' })
  declare purchaseUomId: number | null

  @column()
  declare brand: string | null

  @column({ columnName: 'manufacturer_part_no' })
  declare manufacturerPartNo: string | null

  @column()
  declare gtin: string | null

  @column({ columnName: 'hs_code' })
  declare hsCode: string | null

  @column({ columnName: 'country_of_origin' })
  declare countryOfOrigin: string | null

  @column({ columnName: 'tax_rate' })
  declare taxRate: number

  @column({ columnName: 'costing_method' })
  declare costingMethod: 'standard' | 'fifo' | 'avco' | string

  @column({ columnName: 'weight_kg' })
  declare weightKg: number | null

  @column({ columnName: 'volume_m3' })
  declare volumeM3: number | null

  @column({ columnName: 'lead_time_days' })
  declare leadTimeDays: number

  @column({ columnName: 'min_stock_qty' })
  declare minStockQty: number

  @column({ columnName: 'max_stock_qty' })
  declare maxStockQty: number

  @column({ columnName: 'reorder_qty' })
  declare reorderQty: number

  @column({ columnName: 'lifecycle_stage' })
  declare lifecycleStage: 'draft' | 'active' | 'eol' | 'archived' | string

  @column({ columnName: 'warranty_months' })
  declare warrantyMonths: number

  @belongsTo(() => ProductCategory, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof ProductCategory>

  @belongsTo(() => Uom, { foreignKey: 'uomId' })
  declare uom: BelongsTo<typeof Uom>

  @belongsTo(() => Uom, { foreignKey: 'purchaseUomId' })
  declare purchaseUom: BelongsTo<typeof Uom>

  @hasMany(() => ProductVariant, { foreignKey: 'productId' })
  declare variants: HasMany<typeof ProductVariant>

  @hasMany(() => PricelistItem, { foreignKey: 'productId' })
  declare pricelistItems: HasMany<typeof PricelistItem>

  @hasMany(() => ProductSupplierInfo, { foreignKey: 'productId' })
  declare supplierInfos: HasMany<typeof ProductSupplierInfo>

  @hasMany(() => ProductBarcode, { foreignKey: 'productId' })
  declare barcodes: HasMany<typeof ProductBarcode>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  /**
   * 🏷️ Ürün Tipi Meta (SSOT)
   */
  get typeMeta() {
    return getProductTypeMeta(this.type)
  }

  /**
   * 🏷️ Ürün Durumu Meta (SSOT)
   */
  get statusMeta() {
    return getProductStatusMeta(this.status)
  }

  /**
   * 🏷️ İzleme Türü Meta (SSOT)
   */
  get trackingMeta() {
    return getProductTrackingMeta(this.trackingType)
  }

  /**
   * 💰 Formatlanmış Satış Fiyatı (₺)
   */
  get formattedPrice(): string {
    return `₺${Number(this.price || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 💵 Formatlanmış Maliyet Fiyatı (₺)
   */
  get formattedCost(): string {
    return `₺${Number(this.cost || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 📦 Stoklu fiziki ürün mü?
   */
  get isStorable(): boolean {
    return this.type === 'storable'
  }

  /**
   * 💼 Hizmet ürünü mü?
   */
  get isService(): boolean {
    return this.type === 'service'
  }

  get marginAmount(): number {
    return Number((Number(this.price || 0) - Number(this.cost || 0)).toFixed(2))
  }

  get marginPercent(): number {
    const p = Number(this.price || 0)
    if (p <= 0) return 0
    return Number((((p - Number(this.cost || 0)) / p) * 100).toFixed(1))
  }

  get lifecycleMeta(): { label: string; badgeClass: string } {
    switch (this.lifecycleStage) {
      case 'draft':
        return { label: 'Taslak', badgeClass: 'bg-[#f3f4f6] text-[#4b5563]' }
      case 'eol':
        return { label: 'Üretim Sonu (EOL)', badgeClass: 'bg-[#fff4ce] text-[#8a5a00]' }
      case 'archived':
        return { label: 'Arşiv', badgeClass: 'bg-[#fde7e9] text-[#c50f1f]' }
      default:
        return { label: 'Aktif', badgeClass: 'bg-[#dff6dd] text-[#107c10]' }
    }
  }
}
