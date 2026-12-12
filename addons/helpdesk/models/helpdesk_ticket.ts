import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasOne, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasOne, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskStage from './helpdesk_stage.ts'
import HelpdeskSla from './helpdesk_sla.ts'
import CsmCaseProfile from './csm_case_profile.ts'
import CsmTicketProfile from './csm_ticket_profile.ts'
import CsmCaseTask from './csm_case_task.ts'
import CsmMessage from './csm_message.ts'
import CsmFollower from './csm_follower.ts'
import CsmQueue from './csm_queue.ts'
import CsmAgentProfile from './csm_agent_profile.ts'
import CsmEntitlement from './csm_entitlement.ts'
import Contact from '../../contacts/models/contact.ts'
import { type HelpdeskPriority, getHelpdeskPriorityMeta } from '../constants.ts'

export type CsmWorkItemType = 'case' | 'ticket'
export type CsmLifecycleStatus =
  | 'new'
  | 'open'
  | 'in_progress'
  | 'pending_customer'
  | 'pending_internal'
  | 'on_hold'
  | 'resolved'
  | 'closed'
  | 'merged'

export default class HelpdeskTicket extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_type' })
  declare workItemType: CsmWorkItemType

  @column({ columnName: 'lifecycle_status' })
  declare lifecycleStatus: CsmLifecycleStatus

  @column()
  declare channel: string

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column({ columnName: 'merged_into_id' })
  declare mergedIntoId: number | null

  @column()
  declare category: string | null

  @column({ columnName: 'reopen_count' })
  declare reopenCount: number

  @column({ columnName: 'queue_id' })
  declare queueId: number | null

  @column({ columnName: 'assigned_agent_id' })
  declare assignedAgentId: number | null

  @column({ columnName: 'entitlement_id' })
  declare entitlementId: number | null

  @column({ columnName: 'routing_status' })
  declare routingStatus: 'unrouted' | 'routed' | 'manual' | 'fallback'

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

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'parentId' })
  declare parent: BelongsTo<typeof HelpdeskTicket>

  @hasMany(() => HelpdeskTicket, { foreignKey: 'parentId' })
  declare children: HasMany<typeof HelpdeskTicket>

  @hasOne(() => CsmCaseProfile, { foreignKey: 'workItemId' })
  declare caseProfile: HasOne<typeof CsmCaseProfile>

  @hasOne(() => CsmTicketProfile, { foreignKey: 'workItemId' })
  declare ticketProfile: HasOne<typeof CsmTicketProfile>

  @hasMany(() => CsmCaseTask, { foreignKey: 'workItemId' })
  declare tasks: HasMany<typeof CsmCaseTask>

  @hasMany(() => CsmMessage, { foreignKey: 'workItemId' })
  declare messages: HasMany<typeof CsmMessage>

  @hasMany(() => CsmFollower, { foreignKey: 'workItemId' })
  declare followers: HasMany<typeof CsmFollower>

  @belongsTo(() => CsmQueue, { foreignKey: 'queueId' })
  declare queue: BelongsTo<typeof CsmQueue>

  @belongsTo(() => CsmAgentProfile, { foreignKey: 'assignedAgentId' })
  declare assignedAgent: BelongsTo<typeof CsmAgentProfile>

  @belongsTo(() => CsmEntitlement, { foreignKey: 'entitlementId' })
  declare entitlement: BelongsTo<typeof CsmEntitlement>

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
