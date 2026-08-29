import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import BomLine from './bom_line.ts'

export default class Bom extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // BOM-001

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_qty' })
  declare productQty: number

  @column()
  declare name: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @hasMany(() => BomLine, { foreignKey: 'bomId' })
  declare lines: HasMany<typeof BomLine>
}
