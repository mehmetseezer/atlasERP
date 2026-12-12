import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import CsmQueueMember from './csm_queue_member.ts'

export type CsmQueueType = 'public' | 'private' | 'team' | 'department' | 'business_unit'
export type CsmRoutingStrategy =
  | 'round_robin'
  | 'least_workload'
  | 'skill_based'
  | 'priority_based'
  | 'longest_idle'
  | 'weighted_score'
  | 'manual'

export default class CsmQueue extends BaseModel {
  static table = 'csm_queues'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare description: string | null

  @column()
  declare queueType: CsmQueueType

  @column()
  declare department: string | null

  @column()
  declare isActive: boolean

  @column()
  declare maxCapacity: number

  @column()
  declare defaultPriority: string

  @column()
  declare supportedTypesJson: string

  @column()
  declare routingStrategy: CsmRoutingStrategy

  @column()
  declare fallbackQueueId: number | null

  @column()
  declare roundRobinCursor: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => CsmQueueMember, { foreignKey: 'queueId' })
  declare members: HasMany<typeof CsmQueueMember>

  get supportedTypes(): string[] {
    try {
      const parsed = JSON.parse(this.supportedTypesJson || '["case","ticket"]')
      return Array.isArray(parsed) ? parsed : ['case', 'ticket']
    } catch {
      return ['case', 'ticket']
    }
  }
}
