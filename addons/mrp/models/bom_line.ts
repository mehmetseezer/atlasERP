import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Bom from './bom.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class BomLine extends BaseModel {
  static table = 'bom_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'bom_id' })
  declare bomId: number

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_name' })
  declare productName: string

  @column()
  declare qty: number // 1 adet mamul için tüketim miktarı

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Bom, { foreignKey: 'bomId' })
  declare bom: BelongsTo<typeof Bom>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}
