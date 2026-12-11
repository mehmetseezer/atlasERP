import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class AccountFiscalPeriod extends BaseModel {
  static table = 'account_fiscal_periods'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'fiscal_year' })
  declare fiscalYear: number

  @column({ columnName: 'period_number' })
  declare periodNumber: number

  @column()
  declare name: string

  @column({ columnName: 'start_date' })
  declare startDate: string

  @column({ columnName: 'end_date' })
  declare endDate: string

  @column()
  declare status: 'open' | 'on_hold' | 'closed'

  @column({ columnName: 'locked_by' })
  declare lockedBy: string | null

  @column.dateTime({ columnName: 'locked_at', consume: (v) => safeDateTime(v) })
  declare lockedAt: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
