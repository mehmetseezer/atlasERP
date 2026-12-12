import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmQueue from './csm_queue.ts'
import CsmAgentProfile from './csm_agent_profile.ts'

export type CsmRoutingOutcome = 'assigned' | 'fallback_queued' | 'unassigned' | 'manual'

export default class CsmRoutingDecision extends BaseModel {
  static table = 'csm_routing_decisions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare workItemId: number

  @column()
  declare idempotencyKey: string

  @column()
  declare queueId: number | null

  @column()
  declare routingRuleId: number | null

  @column()
  declare routingRuleVersion: number | null

  @column()
  declare strategyUsed: string

  @column()
  declare selectedAgentId: number | null

  @column()
  declare outcome: CsmRoutingOutcome

  @column()
  declare candidatesJson: string

  @column()
  declare explanationSummary: string

  @column.dateTime()
  declare decidedAt: DateTime

  @belongsTo(() => CsmQueue, { foreignKey: 'queueId' })
  declare queue: BelongsTo<typeof CsmQueue>

  @belongsTo(() => CsmAgentProfile, { foreignKey: 'selectedAgentId' })
  declare selectedAgent: BelongsTo<typeof CsmAgentProfile>

  get candidates(): Array<Record<string, unknown>> {
    try {
      const parsed = JSON.parse(this.candidatesJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}
