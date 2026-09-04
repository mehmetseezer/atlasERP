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

  @belongsTo(() => ProductCategory, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof ProductCategory>

  @hasMany(() => ProductVariant, { foreignKey: 'productId' })
  declare variants: HasMany<typeof ProductVariant>

  @hasMany(() => PricelistItem, { foreignKey: 'productId' })
  declare pricelistItems: HasMany<typeof PricelistItem>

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
}
