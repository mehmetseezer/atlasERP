import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import UomCategory from './uom_category.ts'

export type UomType = 'reference' | 'bigger' | 'smaller'

export default class Uom extends BaseModel {
  static table = 'uom_uoms'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'category_id' })
  declare categoryId: number

  @column()
  declare name: string

  @column({ columnName: 'uom_type' })
  declare uomType: UomType

  @column()
  declare factor: number

  @column()
  declare rounding: number

  @column({ consume: (v) => v !== 0 && v !== false })
  declare active: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => UomCategory, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof UomCategory>
}
