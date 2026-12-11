import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class ContactPaymentTerm extends BaseModel {
  static table = 'contact_payment_terms'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare days: number

  @column({ columnName: 'early_discount_percent' })
  declare earlyDiscountPercent: number

  @column({ columnName: 'early_discount_days' })
  declare earlyDiscountDays: number

  @column({ columnName: 'is_default', consume: (v) => Boolean(v) })
  declare isDefault: boolean

  @column({ columnName: 'is_active', consume: (v) => Boolean(v) })
  declare isActive: boolean

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
