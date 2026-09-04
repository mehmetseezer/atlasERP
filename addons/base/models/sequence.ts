import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from './company.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Sequence extends BaseModel {
  static table = 'sequences'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'sales.order', 'purchase.order', 'account.invoice'

  @column()
  declare name: string

  @column()
  declare prefix: string // e.g. 'SO-%(year)s-'

  @column()
  declare suffix: string | null

  @column()
  declare padding: number // e.g. 6 -> 000001

  @column({ columnName: 'number_next' })
  declare numberNext: number

  @column({ columnName: 'number_increment' })
  declare numberIncrement: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>
}
