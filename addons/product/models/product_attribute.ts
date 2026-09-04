import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductAttributeValue from './product_attribute_value.ts'

export default class ProductAttribute extends BaseModel {
  static table = 'product_attributes'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => ProductAttributeValue, {
    foreignKey: 'attributeId',
  })
  declare values: HasMany<typeof ProductAttributeValue>
}
