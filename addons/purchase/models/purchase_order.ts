import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type PurchaseOrderStatus, getPurchaseOrderStatusMeta } from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import PurchaseOrderLine from './purchase_order_line.ts'
import Currency from '../../base/models/currency.ts'

export default class PurchaseOrder extends BaseModel {
  static table = 'purchase_orders'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column()
  declare ref: string // 'PO-2026-0001'

  @column({ columnName: 'supplier_id' })
  declare supplierId: number

  @belongsTo(() => Contact, { foreignKey: 'supplierId' })
  declare supplier: BelongsTo<typeof Contact>

  @column({ columnName: 'order_date' })
  declare orderDate: string

  @column()
  declare status: PurchaseOrderStatus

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

  @column({ columnName: 'expected_date' })
  declare expectedDate: string | null

  @column({ columnName: 'payment_term' })
  declare paymentTerm: string | null

  @column()
  declare incoterms: string | null

  @column({ columnName: 'requisition_id' })
  declare requisitionId: number | null

  @column({ columnName: 'agreement_id' })
  declare agreementId: number | null

  @column({ columnName: 'three_way_match_status' })
  declare threeWayMatchStatus: 'pending' | 'matched' | 'variance'

  @hasMany(() => PurchaseOrderLine, { foreignKey: 'purchaseOrderId' })
  declare lines: HasMany<typeof PurchaseOrderLine>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  /**
   * 🏷️ Domain Computed Getters
   */
  get statusMeta() {
    return getPurchaseOrderStatusMeta(this.status)
  }

  get isDraft(): boolean {
    return this.status === 'draft'
  }

  get isConfirmed(): boolean {
    return this.status === 'confirmed'
  }

  get isCancelled(): boolean {
    return this.status === 'cancelled'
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
