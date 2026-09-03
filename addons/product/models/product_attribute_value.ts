import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductAttribute from './product_attribute.ts'

export default class ProductAttributeValue extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'attribute_id' })
  declare attributeId: number

  @column()
  declare name: string

  @column({ columnName: 'color_code' })
  declare colorCode: string | null

  @column()
  declare sequence: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductAttribute, {
    foreignKey: 'attributeId',
  })
  declare attribute: BelongsTo<typeof ProductAttribute>
}
