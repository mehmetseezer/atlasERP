import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Company from '../../base/models/company.ts'
import Partner from '../../base/models/partner.ts'
import PartnerAddress from '../../base/models/partner_address.ts'
import Currency from '../../base/models/currency.ts'
import QuotationLine from './quotation_line.ts'
import type SalesOrder from './sales_order.ts'

export type QuotationState = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'cancelled'

export default class Quotation extends BaseModel {
  static table = 'quotations'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'partner_id' })
  declare partnerId: number

  @column({ columnName: 'invoice_address_id' })
  declare invoiceAddressId: number | null

  @column({ columnName: 'delivery_address_id' })
  declare deliveryAddressId: number | null

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number | null

  @column()
  declare state: QuotationState

  @column.date({ columnName: 'validity_date' })
  declare validityDate: DateTime | null

  @column({ columnName: 'currency_id' })
  declare currencyId: number

  @column({ columnName: 'amount_untaxed' })
  declare amountUntaxed: number

  @column({ columnName: 'amount_tax' })
  declare amountTax: number

  @column({ columnName: 'amount_total' })
  declare amountTotal: number

  @column({ columnName: 'quotation_currency_rate' })
  declare quotationCurrencyRate: number | null

  @column.date({ columnName: 'quotation_currency_rate_date' })
  declare quotationCurrencyRateDate: DateTime | null

  @column({ columnName: 'quotation_currency_rate_source' })
  declare quotationCurrencyRateSource: string | null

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

  @belongsTo(() => PartnerAddress, { foreignKey: 'invoiceAddressId' })
  declare invoiceAddress: BelongsTo<typeof PartnerAddress>

  @belongsTo(() => PartnerAddress, { foreignKey: 'deliveryAddressId' })
  declare deliveryAddress: BelongsTo<typeof PartnerAddress>

  @belongsTo(() => Currency, { foreignKey: 'currencyId' })
  declare currency: BelongsTo<typeof Currency>

  @hasMany(() => QuotationLine, { foreignKey: 'quotationId' })
  declare lines: HasMany<typeof QuotationLine>

  @belongsTo('SalesOrder' as any, { foreignKey: 'salesOrderId' })
  declare salesOrder: BelongsTo<typeof SalesOrder>

  get isDraft(): boolean {
    return this.state === 'draft'
  }

  get isSent(): boolean {
    return this.state === 'sent'
  }

  get isAccepted(): boolean {
    return this.state === 'accepted'
  }

  get isRejected(): boolean {
    return this.state === 'rejected'
  }

  get isCancelled(): boolean {
    return this.state === 'cancelled'
  }
}
