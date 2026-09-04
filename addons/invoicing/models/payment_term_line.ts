import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import PaymentTerm from './payment_term.ts'

export default class PaymentTermLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'payment_term_id' })
  declare paymentTermId: number

  @column({ columnName: 'value_type' })
  declare valueType: string // 'percent', 'fixed', 'balance'

  @column()
  declare value: number

  @column()
  declare days: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => PaymentTerm, {
    foreignKey: 'paymentTermId',
  })
  declare paymentTerm: BelongsTo<typeof PaymentTerm>
}
