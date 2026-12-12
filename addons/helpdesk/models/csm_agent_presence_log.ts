import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { CsmAgentPresence } from './csm_agent_profile.ts'

export default class CsmAgentPresenceLog extends BaseModel {
  static table = 'csm_agent_presence_logs'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare agentProfileId: number

  @column()
  declare fromStatus: CsmAgentPresence | null

  @column()
  declare toStatus: CsmAgentPresence

  @column()
  declare changedBy: string

  @column()
  declare durationSeconds: number

  @column.dateTime()
  declare changedAt: DateTime
}
