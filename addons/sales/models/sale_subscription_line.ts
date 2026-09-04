import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import SaleSubscription from './sale_subscription.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class SaleSubscriptionLine extends BaseModel {
  static table = 'sale_subscription_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'subscription_id' })
  declare subscriptionId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column()
  declare qty: number

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column()
  declare subtotal: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => SaleSubscription, {
    foreignKey: 'subscriptionId',
  })
  declare subscription: BelongsTo<typeof SaleSubscription>

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>
}
