import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmSlaPolicy from './csm_sla_policy.ts'
import CsmBusinessCalendar from './csm_business_calendar.ts'

export type CsmSlaMetricType = 'first_response' | 'next_response' | 'resolution' | 'assignment'
export type CsmSlaStatus = 'active' | 'paused' | 'met' | 'warning' | 'breached' | 'cancelled'

export default class CsmSlaInstance extends BaseModel {
  static table = 'csm_sla_instances'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare workItemId: number

  @column()
  declare policyId: number

  @column()
  declare calendarId: number

  @column()
  declare metricType: CsmSlaMetricType

  @column()
  declare status: CsmSlaStatus

  @column()
  declare targetBusinessMinutes: number

  @column.dateTime()
  declare startedAt: DateTime

  @column.dateTime()
  declare warningAt: DateTime

  @column.dateTime()
  declare targetAt: DateTime

  @column.dateTime()
  declare pausedAt: DateTime | null

  @column()
  declare totalPausedSeconds: number

  @column.dateTime()
  declare completedAt: DateTime | null

  @column.dateTime()
  declare breachedAt: DateTime | null

  @column()
  declare pauseReason: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => CsmSlaPolicy, { foreignKey: 'policyId' })
  declare policy: BelongsTo<typeof CsmSlaPolicy>

  @belongsTo(() => CsmBusinessCalendar, { foreignKey: 'calendarId' })
  declare calendar: BelongsTo<typeof CsmBusinessCalendar>
}
