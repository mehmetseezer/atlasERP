import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { PRODUCT_RELATION_TYPES, isProductRelationType } from '../constants.ts'
import ProductTemplate from './product_template.ts'

export default class ProductRelation extends BaseModel {
  static table = 'product_relations'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'related_product_id' })
  declare relatedProductId: number

  @column({ columnName: 'relation_type' })
  declare relationType: string

  @column()
  declare quantity: number

  @column({ columnName: 'is_optional' })
  declare isOptional: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => ProductTemplate, { foreignKey: 'relatedProductId' })
  declare relatedProduct: BelongsTo<typeof ProductTemplate>

  get relationMeta() {
    return isProductRelationType(this.relationType)
      ? PRODUCT_RELATION_TYPES[this.relationType]
      : PRODUCT_RELATION_TYPES.alternative
  }
}
