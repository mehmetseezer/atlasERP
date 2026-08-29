import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { PaymentMethod } from '../constants.ts'
import Invoice from './invoice.ts'

export default class InvoicePayment extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'invoice_id' })
  declare invoiceId: number

  @column()
  declare amount: number

  @column({ columnName: 'payment_date' })
  declare paymentDate: string

  @column({ columnName: 'payment_method' })
  declare paymentMethod: PaymentMethod

  @column()
  declare reference: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Invoice, { foreignKey: 'invoiceId' })
  declare invoice: BelongsTo<typeof Invoice>
}
