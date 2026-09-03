import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { PurchaseOrderStatus } from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import PurchaseOrderLine from './purchase_order_line.ts'
import Currency from '../../base/models/currency.ts'

export default class PurchaseOrder extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string // 'PO-2026-0001'

  @column()
  declare supplierId: number

  @belongsTo(() => Contact, { foreignKey: 'supplierId' })
  declare supplier: BelongsTo<typeof Contact>

  @column()
  declare orderDate: string

  @column()
  declare status: PurchaseOrderStatus

  @column()
  declare totalAmount: number

  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'currency_rate' })
  declare currencyRate: number | null

  @column({ columnName: 'amount_total_currency' })
  declare amountTotalCurrency: number | null

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @column()
  declare notes: string | null

  @hasMany(() => PurchaseOrderLine, { foreignKey: 'purchaseOrderId' })
  declare lines: HasMany<typeof PurchaseOrderLine>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
