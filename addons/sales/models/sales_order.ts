import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import Contact from '../../contacts/models/contact.ts'
import SalesOrderLine from './sales_order_line.ts'

export default class SalesOrder extends BaseModel {
  static table = 'sales_orders'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column()
  declare contactId: number

  @column()
  declare orderDate: string

  @column()
  declare status: 'draft' | 'sent' | 'confirmed' | 'done' | 'cancelled'

  @column()
  declare totalAmount: number

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare customer: BelongsTo<typeof Contact>

  @hasMany(() => SalesOrderLine)
  declare lines: HasMany<typeof SalesOrderLine>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
