import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type SalesOrderStatus,
  getSalesOrderStatusMeta,
} from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import SalesOrderLine from './sales_order_line.ts'
import Currency from '../../base/models/currency.ts'

export default class SalesOrder extends BaseModel {
  static table = 'sales_orders'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ref: string

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare customer: BelongsTo<typeof Contact>

  @column({ columnName: 'order_date' })
  declare orderDate: string

  @column()
  declare status: SalesOrderStatus

  @column({ columnName: 'total_amount' })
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

  @hasMany(() => SalesOrderLine, { foreignKey: 'salesOrderId' })
  declare lines: HasMany<typeof SalesOrderLine>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime

  /**
   * 🏷️ Domain Computed Getters
   */
  get statusMeta() {
    return getSalesOrderStatusMeta(this.status)
  }

  get isDraft(): boolean {
    return this.status === 'draft'
  }

  get isSent(): boolean {
    return this.status === 'sent'
  }

  get isConfirmed(): boolean {
    return this.status === 'confirmed'
  }

  get isDone(): boolean {
    return this.status === 'done'
  }

  get isCancelled(): boolean {
    return this.status === 'cancelled'
  }

  get isRiskHold(): boolean {
    return this.status === 'risk_hold'
  }

  get canConfirm(): boolean {
    return this.statusMeta.canConfirm
  }

  get canCancel(): boolean {
    return this.statusMeta.canCancel
  }

  get formattedTotal(): string {
    const symbol = this.currency?.symbol || '₺'
    const amount = Number(this.amountTotalCurrency ?? this.totalAmount) || 0
    return `${symbol}${amount.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  get totalLinesCount(): number {
    return this.lines ? this.lines.length : 0
  }

  get totalQuantity(): number {
    return this.lines ? this.lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0) : 0
  }
}
