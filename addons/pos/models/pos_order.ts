import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import PosSession from './pos_session.ts'
import PosOrderLine from './pos_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import type { PosPaymentMethod, PosOrderStatus } from '../constants.ts'

export default class PosOrder extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string // 'POS-ORD-2026-0001'

  @column()
  declare sessionId: number

  @column()
  declare contactId: number | null

  @column()
  declare totalAmount: number

  @column()
  declare paymentMethod: PosPaymentMethod

  @column()
  declare amountTendered: number

  @column()
  declare amountChange: number

  @column()
  declare status: PosOrderStatus

  @column()
  declare orderDate: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => PosSession, {
    foreignKey: 'sessionId',
  })
  declare session: BelongsTo<typeof PosSession>

  @belongsTo(() => Contact, {
    foreignKey: 'contactId',
  })
  declare customer: BelongsTo<typeof Contact>

  @hasMany(() => PosOrderLine, {
    foreignKey: 'orderId',
  })
  declare lines: HasMany<typeof PosOrderLine>
}
