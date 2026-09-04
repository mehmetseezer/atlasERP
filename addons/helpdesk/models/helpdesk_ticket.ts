import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HelpdeskStage from './helpdesk_stage.ts'
import HelpdeskSla from './helpdesk_sla.ts'
import Contact from '../../contacts/models/contact.ts'
import type { HelpdeskPriority } from '../constants.ts'

export default class HelpdeskTicket extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column()
  declare description: string | null

  @column()
  declare customerId: number | null

  @column()
  declare customerName: string | null

  @column()
  declare customerEmail: string | null

  @column()
  declare customerPhone: string | null

  @column()
  declare assignedTo: string | null

  @column()
  declare stageId: number

  @column()
  declare slaId: number | null

  @column()
  declare priority: HelpdeskPriority

  @column.dateTime()
  declare responseDeadline: DateTime | null

  @column.dateTime()
  declare resolveDeadline: DateTime | null

  @column.dateTime()
  declare respondedAt: DateTime | null

  @column.dateTime()
  declare resolvedAt: DateTime | null

  @column.dateTime()
  declare closedAt: DateTime | null

  @column()
  declare resolutionNotes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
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
}
