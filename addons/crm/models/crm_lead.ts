import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import {
  type CrmStage as CrmStageSlug,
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
import CrmStage from './crm_stage.ts'
import CrmLostReason from './crm_lost_reason.ts'
import CrmLeadLine from './crm_lead_line.ts'
import CrmTeam from './crm_team.ts'
import CrmLeadStakeholder from './crm_lead_stakeholder.ts'

function formatShortTrDate(iso: string | null): string | null {
  if (!iso) return null
  const parsed = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''))
  if (Number.isNaN(parsed.getTime())) return iso
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed)
}

export default class CrmLead extends BaseModel {
  static table = 'crm_leads'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'record_type' })
  declare recordType: 'lead' | 'opportunity' | string

  @column({ columnName: 'team_id' })
  declare teamId: number | null

  @column({ columnName: 'lead_score' })
  declare leadScore: number

  @column()
  declare code: string | null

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
  declare probability: number

  @column({ columnName: 'stage_id' })
  declare stageId: number | null

  @column()
  declare stage: CrmStageSlug | string

  @column({ columnName: 'start_date' })
  declare startDate: string | null

  @column({ columnName: 'closing_date' })
  declare closingDate: string | null

  @column()
  declare priority: CrmPriority | number

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: string | null

  @column()
  declare source: CrmLeadSource | string | null

  @column({ columnName: 'lost_reason_id' })
  declare lostReasonId: number | null

  @column({ columnName: 'lost_reason' })
  declare lostReason: string | null

  @column({ columnName: 'lost_note' })
  declare lostNote: string | null

  @column()
  declare tags: string | null

  @column({ columnName: 'company_size' })
  declare companySize: string | null

  @column({ columnName: 'next_action_at' })
  declare nextActionAt: string | null

  @column.dateTime({ columnName: 'won_at', consume: (v) => safeDateTime(v) })
  declare wonAt: DateTime | null

  @column.dateTime({ columnName: 'lost_at', consume: (v) => safeDateTime(v) })
  declare lostAt: DateTime | null

  @column.dateTime({ columnName: 'stage_entered_at', consume: (v) => safeDateTime(v) })
  declare stageEnteredAt: DateTime | null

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

  @belongsTo(() => CrmStage, { foreignKey: 'stageId' })
  declare stageRecord: BelongsTo<typeof CrmStage>

  @belongsTo(() => CrmLostReason, { foreignKey: 'lostReasonId' })
  declare lostReasonRecord: BelongsTo<typeof CrmLostReason>

  @belongsTo(() => CrmTeam, { foreignKey: 'teamId' })
  declare team: BelongsTo<typeof CrmTeam>

  @hasMany(() => CrmActivity, { foreignKey: 'leadId' })
  declare activities: HasMany<typeof CrmActivity>

  @hasMany(() => CrmLeadLine, { foreignKey: 'leadId' })
  declare lines: HasMany<typeof CrmLeadLine>

  @hasMany(() => CrmLeadStakeholder, { foreignKey: 'leadId' })
  declare stakeholders: HasMany<typeof CrmLeadStakeholder>

  get displayCode(): string {
    return this.code || `OPP-${new Date().getFullYear()}-${String(this.id || 0).padStart(4, '0')}`
  }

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
    if (this.lostReasonRecord?.name) return this.lostReasonRecord.name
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
    if (this.stageRecord) return this.stageRecord.isClosed
    return this.stageMeta.isClosed
  }

  get isOverdueClosing(): boolean {
    if (this.isClosed || !this.closingDate) return false
    const today = new Date().toISOString().split('T')[0]
    return this.closingDate < today
  }

  get daysInStage(): number {
    const ref = this.stageEnteredAt || this.createdAt
    if (!ref) return 0
    const diffMs = Date.now() - ref.toMillis()
    return Math.max(0, Math.floor(diffMs / 86400000))
  }

  get rottingThresholdDays(): number {
    if (this.isClosed) return 0
    if (this.stageRecord && typeof this.stageRecord.rottingDays === 'number') {
      return this.stageRecord.rottingDays
    }
    return 14
  }

  get isRotting(): boolean {
    const threshold = this.rottingThresholdDays
    if (this.isClosed || threshold <= 0) return false
    return this.daysInStage >= threshold
  }

  get formattedClosingDate(): string | null {
    return formatShortTrDate(this.closingDate)
  }

  get formattedStartDate(): string | null {
    return formatShortTrDate(this.startDate)
  }

  get ownerInitials(): string {
    const name = (this.assignedTo || '').trim()
    if (!name) return '?'
    return name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .substring(0, 2)
      .toUpperCase()
  }
}
