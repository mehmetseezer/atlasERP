import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmQueue, { type CsmRoutingStrategy } from './csm_queue.ts'

export interface CsmRoutingWeights {
  skill: number
  workload: number
  idle: number
  priority: number
}

export interface CsmRequiredSkill {
  name: string
  minLevel: number
}

export default class CsmRoutingRule extends BaseModel {
  static table = 'csm_routing_rules'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare name: string

  @column()
  declare version: number

  @column()
  declare priorityOrder: number

  @column()
  declare isActive: boolean

  @column()
  declare workItemType: string | null

  @column()
  declare matchCategory: string | null

  @column()
  declare matchPriority: string | null

  @column()
  declare matchChannel: string | null

  @column()
  declare requiredSkillsJson: string

  @column()
  declare targetQueueId: number

  @column()
  declare strategy: CsmRoutingStrategy

  @column()
  declare weightsJson: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => CsmQueue, { foreignKey: 'targetQueueId' })
  declare targetQueue: BelongsTo<typeof CsmQueue>

  get requiredSkills(): CsmRequiredSkill[] {
    try {
      const parsed = JSON.parse(this.requiredSkillsJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  get weights(): CsmRoutingWeights {
    try {
      const parsed = JSON.parse(this.weightsJson || '{}')
      return {
        skill: Number(parsed.skill ?? 50),
        workload: Number(parsed.workload ?? 30),
        idle: Number(parsed.idle ?? 15),
        priority: Number(parsed.priority ?? 5),
      }
    } catch {
      return { skill: 50, workload: 30, idle: 15, priority: 5 }
    }
  }
}
