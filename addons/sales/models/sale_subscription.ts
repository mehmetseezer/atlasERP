import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Contact from '../../contacts/models/contact.ts'
import SaleSubscriptionLine from './sale_subscription_line.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type SubscriptionInterval = 'month' | 'year'
export type SubscriptionStatus = 'draft' | 'active' | 'paused' | 'closed'

export default class SaleSubscription extends BaseModel {
  static table = 'sale_subscriptions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'SUB-2026-0001'

  @column({ columnName: 'customer_id' })
  declare customerId: number

  @column({ columnName: 'plan_name' })
  declare planName: string

  @column({ columnName: 'recurring_interval' })
  declare recurringInterval: SubscriptionInterval

  @column({ columnName: 'recurring_amount' })
  declare recurringAmount: number

  @column.date({ columnName: 'current_period_start' })
  declare currentPeriodStart: DateTime

  @column.date({ columnName: 'current_period_end' })
  declare currentPeriodEnd: DateTime

  @column.date({ columnName: 'next_invoice_date' })
  declare nextInvoiceDate: DateTime

  @column()
  declare status: SubscriptionStatus

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, {
    foreignKey: 'customerId',
  })
  declare customer: BelongsTo<typeof Contact>

  @hasMany(() => SaleSubscriptionLine, {
    foreignKey: 'subscriptionId',
  })
  declare lines: HasMany<typeof SaleSubscriptionLine>

  /**
   * 📊 Domain Getters for MRR / ARR
   */
  get mrr(): number {
    if (this.status !== 'active') return 0
    return this.recurringInterval === 'year'
      ? Number(this.recurringAmount) / 12
      : Number(this.recurringAmount)
  }

  get arr(): number {
    if (this.status !== 'active') return 0
    return this.recurringInterval === 'year'
      ? Number(this.recurringAmount)
      : Number(this.recurringAmount) * 12
  }
}
