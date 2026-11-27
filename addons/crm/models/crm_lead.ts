import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import {
  type CrmStage,
  type CrmPriority,
  type CrmLeadSource,
  getCrmStageMeta,
  getCrmPriorityMeta,
  getCrmLeadSourceMeta,
  getCrmLostReasonLabel,
} from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import CrmActivity from './crm_activity.ts'

export default class CrmLead extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'partner_name' })
  declare partnerName: string | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column({ columnName: 'expected_revenue' })
  declare expectedRevenue: number

  @column()
  declare probability: number // %

  @column()
  declare stage: CrmStage

  @column({ columnName: 'closing_date' })
  declare closingDate: string | null

  @column()
  declare priority: CrmPriority | number // 1, 2, 3

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: string | null

  @column()
  declare source: CrmLeadSource | string | null

  @column({ columnName: 'lost_reason' })
  declare lostReason: string | null

  @column({ columnName: 'lost_note' })
  declare lostNote: string | null

  @column()
  declare tags: string | null

  @column({ columnName: 'next_action_at' })
  declare nextActionAt: string | null

  @column.dateTime({ columnName: 'won_at', consume: (v) => safeDateTime(v) })
  declare wonAt: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @belongsTo(() => SalesOrder, { foreignKey: 'salesOrderId' })
  declare salesOrder: BelongsTo<typeof SalesOrder>

  @hasMany(() => CrmActivity, { foreignKey: 'leadId' })
  declare activities: HasMany<typeof CrmActivity>

  get stageMeta() {
    return getCrmStageMeta(this.stage)
  }

  get priorityMeta() {
    return getCrmPriorityMeta(this.priority)
  }

  get sourceMeta() {
    return getCrmLeadSourceMeta(this.source)
  }

  get lostReasonLabel(): string | null {
    return getCrmLostReasonLabel(this.lostReason)
  }

  get weightedRevenue(): number {
    const rev = Number(this.expectedRevenue) || 0
    const prob = Number(this.probability) || 0
    return roundMoney((rev * prob) / 100)
  }

  get tagList(): string[] {
    if (!this.tags) return []
    return this.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  }

  get isClosed(): boolean {
    return this.stageMeta.isClosed
  }

  get isOverdueClosing(): boolean {
    if (this.isClosed || !this.closingDate) return false
    const today = new Date().toISOString().split('T')[0]
    return this.closingDate < today
  }
}
