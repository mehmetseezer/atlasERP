import { BaseModel, column, belongsTo, hasMany, beforeSave } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type SalesOrderStatus,
  getSalesOrderStatusMeta,
} from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import Partner from '../../base/models/partner.ts'
import PartnerAddress from '../../base/models/partner_address.ts'
import Company from '../../base/models/company.ts'
import Currency from '../../base/models/currency.ts'
import ProductPricelist from '../../product/models/product_pricelist.ts'
import SalesOrderLine from './sales_order_line.ts'
import Quotation from './quotation.ts'

export type OrderState = 'draft' | 'sent' | 'confirmed' | 'locked' | 'cancelled' | SalesOrderStatus

export default class SalesOrder extends BaseModel {
  static table = 'sales_orders'

  @beforeSave()
  static async syncLegacyColumns(order: SalesOrder) {
    if (order.state && !order.status) {
      order.status = order.state as any
    } else if (order.status && !order.state) {
      order.state = order.status
    }
    if (order.amountTotal !== undefined && order.totalAmount === undefined) {
      order.totalAmount = order.amountTotal
    } else if (order.totalAmount !== undefined && order.amountTotal === undefined) {
      order.amountTotal = order.totalAmount
    }
    if (order.name && !order.ref) {
      order.ref = order.name
    } else if (order.ref && !order.name) {
      order.name = order.ref
    }
  }

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare ref: string

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'partner_id' })
  declare partnerId: number

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'invoice_address_id' })
  declare invoiceAddressId: number | null

  @column({ columnName: 'delivery_address_id' })
  declare deliveryAddressId: number | null

  @column({ columnName: 'quotation_id' })
  declare quotationId: number | null

  @column({ columnName: 'pricelist_id' })
  declare pricelistId: number | null

  @column({ columnName: 'currency_id' })
  declare currencyId: number | null

  @column({ columnName: 'company_currency_id' })
  declare companyCurrencyId: number | null

  @column({ columnName: 'currency_rate' })
  declare currencyRate: number | null

  @column({ columnName: 'company_currency_rate' })
  declare companyCurrencyRate: number | null

  @column.date({ columnName: 'currency_rate_date' })
  declare currencyRateDate: DateTime | null

  @column({ columnName: 'currency_rate_source' })
  declare currencyRateSource: string | null

  @column()
  declare state: OrderState

  @column()
  declare status: SalesOrderStatus

  @column.dateTime({ columnName: 'date_order' })
  declare dateOrder: DateTime | null

  @column({ columnName: 'order_date' })
  declare orderDate: string

  @column.date({ columnName: 'validity_date' })
  declare validityDate: DateTime | null

  @column({ columnName: 'amount_untaxed' })
  declare amountUntaxed: number

  @column({ columnName: 'amount_tax' })
  declare amountTax: number

  @column({ columnName: 'amount_total' })
  declare amountTotal: number

  @column({ columnName: 'total_amount' })
  declare totalAmount: number

  @column({ columnName: 'amount_total_currency' })
  declare amountTotalCurrency: number | null

  @column()
  declare version: number

  @column()
  declare notes: string | null

  @column({ columnName: 'terms_and_conditions' })
  declare termsAndConditions: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Partner, { foreignKey: 'partnerId' })
  declare partner: BelongsTo<typeof Partner>

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare customer: BelongsTo<typeof Contact>

  @belongsTo(() => PartnerAddress, { foreignKey: 'invoiceAddressId' })
  declare invoiceAddress: BelongsTo<typeof PartnerAddress>

  @belongsTo(() => PartnerAddress, { foreignKey: 'deliveryAddressId' })
  declare deliveryAddress: BelongsTo<typeof PartnerAddress>

  @belongsTo(() => Quotation, { foreignKey: 'quotationId' })
  declare quotation: BelongsTo<typeof Quotation>

  @belongsTo(() => ProductPricelist, { foreignKey: 'pricelistId' })
  declare pricelist: BelongsTo<typeof ProductPricelist>

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @belongsTo(() => Currency, { foreignKey: 'companyCurrencyId' })
  declare companyCurrency: BelongsTo<typeof Currency>

  @hasMany(() => SalesOrderLine, { foreignKey: 'orderId' })
  declare lines: HasMany<typeof SalesOrderLine>

  @hasMany(() => SalesOrderLine, { foreignKey: 'salesOrderId' })
  declare legacyLines: HasMany<typeof SalesOrderLine>

  /**
   * 🏷️ Domain Computed Getters
   */
  get activeState(): string {
    return this.state || this.status || 'draft'
  }

  get isDraft(): boolean {
    return this.activeState === 'draft'
  }

  get isSent(): boolean {
    return this.activeState === 'sent'
  }

  get isConfirmed(): boolean {
    return this.activeState === 'confirmed'
  }

  get isLocked(): boolean {
    return this.activeState === 'locked' || this.activeState === 'done'
  }

  get isCancelled(): boolean {
    return this.activeState === 'cancelled'
  }

  get isRiskHold(): boolean {
    return this.activeState === 'risk_hold'
  }

  get statusMeta() {
    return getSalesOrderStatusMeta(this.status || (this.state as any) || 'draft')
  }

  get canConfirm(): boolean {
    return this.isDraft || this.isSent
  }

  get canCancel(): boolean {
    return this.isDraft || this.isSent || this.isConfirmed
  }

  get formattedTotal(): string {
    const symbol = this.currency?.symbol || '₺'
    const amount = Number(this.amountTotal ?? this.amountTotalCurrency ?? this.totalAmount) || 0
    return `${symbol}${amount.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  get totalLinesCount(): number {
    const list = this.lines || this.legacyLines
    return list ? list.length : 0
  }

  get totalQuantity(): number {
    const list = this.lines || this.legacyLines
    return list ? list.reduce((sum, line) => sum + (Number(line.quantity || line.qty) || 0), 0) : 0
  }
}
