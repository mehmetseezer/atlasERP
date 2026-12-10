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
  getLifecycleMeta,
} from '../domain/constants.ts'
import ProductCategory from './product_category.ts'
import ProductItemTemplate from './product_item_template.ts'
import ProductVariant from './product_variant.ts'
import PricelistItem from './pricelist_item.ts'
import Uom from './uom.ts'
import ProductSupplierInfo from './product_supplier_info.ts'
import ProductBarcode from './product_barcode.ts'
import ProductCompanyRelease from './product_company_release.ts'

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

  @column({ columnName: 'image_url' })
  declare imageUrl: string | null

  @column()
  declare price: number

  @column()
  declare cost: number

  @column({ columnName: 'category_id' })
  declare categoryId: number | null

  @column({ columnName: 'item_template_id' })
  declare itemTemplateId: number | null

  @column()
  declare status: ProductStatus

  @column()
  declare barcode: string | null

  @column({ columnName: 'can_be_sold', consume: (v) => Boolean(v) })
  declare canBeSold: boolean

  @column({ columnName: 'can_be_purchased', consume: (v) => Boolean(v) })
  declare canBePurchased: boolean

  @column()
  declare type: ProductType

  @column({ columnName: 'tracking_type' })
  declare trackingType: ProductTrackingType

  @column({ columnName: 'use_expiration_date', consume: (v) => Boolean(v) })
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
  declare costingMethod: string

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
  declare lifecycleStage: string

  @column({ columnName: 'warranty_months' })
  declare warrantyMonths: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @belongsTo(() => ProductCategory, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof ProductCategory>

  @belongsTo(() => ProductItemTemplate, { foreignKey: 'itemTemplateId' })
  declare itemTemplate: BelongsTo<typeof ProductItemTemplate>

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

  @hasMany(() => ProductCompanyRelease, { foreignKey: 'productId' })
  declare companyReleases: HasMany<typeof ProductCompanyRelease>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get typeMeta() {
    return getProductTypeMeta(this.type)
  }

  get statusMeta() {
    return getProductStatusMeta(this.status)
  }

  get trackingMeta() {
    return getProductTrackingMeta(this.trackingType)
  }

  get lifecycleMeta() {
    return getLifecycleMeta(this.lifecycleStage)
  }

  get formattedPrice(): string {
    return `₺${Number(this.price || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  get formattedCost(): string {
    return `₺${Number(this.cost || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  get isStorable(): boolean {
    return this.typeMeta.isStockTracked
  }

  get isService(): boolean {
    return !this.typeMeta.isPhysical
  }

  get marginAmount(): number {
    return Number((Number(this.price || 0) - Number(this.cost || 0)).toFixed(2))
  }

  get marginPercent(): number {
    const p = Number(this.price || 0)
    if (p <= 0) return 0
    return Number((((p - Number(this.cost || 0)) / p) * 100).toFixed(1))
  }
}
