import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmBusinessCalendar from './csm_business_calendar.ts'

export default class CsmSlaPolicy extends BaseModel {
  static table = 'csm_sla_policies'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare name: string

  @column()
  declare calendarId: number

  @column()
  declare workItemType: string | null

  @column()
  declare priority: string | null

  @column()
  declare customerId: number | null

  @column()
  declare firstResponseMinutes: number

  @column()
  declare nextResponseMinutes: number

  @column()
  declare resolutionMinutes: number

  @column()
  declare assignmentMinutes: number

  @column()
  declare warningThresholdPct: number

  @column()
  declare escalationTarget: string | null

  @column()
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => CsmBusinessCalendar, { foreignKey: 'calendarId' })
  declare calendar: BelongsTo<typeof CsmBusinessCalendar>
}
