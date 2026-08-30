import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import PaymentTerm from './payment_term.ts'

export default class PaymentTermLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare paymentTermId: number

  @column()
  declare valueType: string // 'percent', 'fixed', 'balance'

  @column()
  declare value: number

  @column()
  declare days: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => PaymentTerm, {
    foreignKey: 'paymentTermId',
  })
  declare paymentTerm: BelongsTo<typeof PaymentTerm>
}
