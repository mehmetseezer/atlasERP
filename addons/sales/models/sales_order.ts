import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { SalesOrderStatus } from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import SalesOrderLine from './sales_order_line.ts'
import Currency from '../../base/models/currency.ts'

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
  declare status: SalesOrderStatus

  @column()
  declare totalAmount: number

  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'currency_rate' })
  declare currencyRate: number | null

  @column({ columnName: 'amount_total_currency' })
  declare amountTotalCurrency: number | null

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare customer: BelongsTo<typeof Contact>

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @hasMany(() => SalesOrderLine)
  declare lines: HasMany<typeof SalesOrderLine>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime
}
