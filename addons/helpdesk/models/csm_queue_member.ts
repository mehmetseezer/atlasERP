import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmQueue from './csm_queue.ts'
import CsmAgentProfile from './csm_agent_profile.ts'

export type CsmQueueMemberRole = 'member' | 'supervisor'

export default class CsmQueueMember extends BaseModel {
  static table = 'csm_queue_members'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare queueId: number

  @column()
  declare agentProfileId: number

  @column()
  declare role: CsmQueueMemberRole

  @column()
  declare isActive: boolean

  @column.dateTime()
  declare joinedAt: DateTime

  @column.dateTime()
  declare leftAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => CsmQueue, { foreignKey: 'queueId' })
  declare queue: BelongsTo<typeof CsmQueue>

  @belongsTo(() => CsmAgentProfile, { foreignKey: 'agentProfileId' })
  declare agent: BelongsTo<typeof CsmAgentProfile>
}
