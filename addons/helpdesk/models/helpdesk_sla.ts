import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'
import type { HelpdeskPriority } from '../constants.ts'

export default class HelpdeskSla extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare priority: HelpdeskPriority | string

  @column({ columnName: 'target_response_hours' })
  declare targetResponseHours: number

  @column({ columnName: 'target_resolve_hours' })
  declare targetResolveHours: number

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => HelpdeskTicket, {
    foreignKey: 'slaId',
  })
  declare tickets: HasMany<typeof HelpdeskTicket>
}
