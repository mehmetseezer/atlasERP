import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from './company.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class AccountTax extends BaseModel {
  static table = 'account_taxes'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare rate: number

  @column()
  declare type: 'percentage' | 'fixed'

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column({ columnName: 'company_id' })
  declare companyId: number | null // null = Global tax

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>
}
