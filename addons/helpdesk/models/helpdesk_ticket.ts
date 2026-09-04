import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskStage from './helpdesk_stage.ts'
import HelpdeskSla from './helpdesk_sla.ts'
import Contact from '../../contacts/models/contact.ts'
import { type HelpdeskPriority, getHelpdeskPriorityMeta } from '../constants.ts'

export default class HelpdeskTicket extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column({ columnName: 'customer_id' })
  declare customerId: number | null

  @column({ columnName: 'customer_name' })
  declare customerName: string | null

  @column({ columnName: 'customer_email' })
  declare customerEmail: string | null

  @column({ columnName: 'customer_phone' })
  declare customerPhone: string | null

  @column({ columnName: 'assigned_to' })
  declare assignedTo: string | null

  @column({ columnName: 'stage_id' })
  declare stageId: number

  @column({ columnName: 'sla_id' })
  declare slaId: number | null

  @column()
  declare priority: HelpdeskPriority

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare responseDeadline: DateTime | null

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare resolveDeadline: DateTime | null

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare respondedAt: DateTime | null

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare resolvedAt: DateTime | null

  @column.dateTime({ consume: (v) => safeDateTime(v) })
  declare closedAt: DateTime | null

  @column({ columnName: 'resolution_notes' })
  declare resolutionNotes: string | null

  @column({ columnName: 'is_escalated', consume: (v) => Boolean(v) })
  declare isEscalated: boolean

  @column.dateTime({ columnName: 'escalated_at', consume: (v) => safeDateTime(v) })
  declare escalatedAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskStage, {
    foreignKey: 'stageId',
  })
  declare stage: BelongsTo<typeof HelpdeskStage>

  @belongsTo(() => HelpdeskSla, {
    foreignKey: 'slaId',
  })
  declare sla: BelongsTo<typeof HelpdeskSla>

  @belongsTo(() => Contact, {
    foreignKey: 'customerId',
  })
  declare customer: BelongsTo<typeof Contact>

  /**
   * 🏷️ Öncelik seviyesi meta verisi
   */
  get priorityMeta() {
    return getHelpdeskPriorityMeta(this.priority)
  }

  /**
   * 🏁 Biletin kapalı (çözülmüş) olup olmadığı
   */
  get isClosed(): boolean {
    return Boolean(this.stage?.isCloseStage || this.closedAt || this.resolvedAt)
  }
}
