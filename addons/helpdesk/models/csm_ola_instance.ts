import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmOlaPolicy from './csm_ola_policy.ts'

export type CsmOlaStatus = 'active' | 'met' | 'breached'

export default class CsmOlaInstance extends BaseModel {
  static table = 'csm_ola_instances'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare workItemId: number

  @column()
  declare olaPolicyId: number

  @column()
  declare queueId: number | null

  @column()
  declare department: string

  @column()
  declare status: CsmOlaStatus

  @column.dateTime()
  declare startedAt: DateTime

  @column.dateTime()
  declare targetResponseAt: DateTime

  @column.dateTime()
  declare targetResolutionAt: DateTime

  @column.dateTime()
  declare respondedAt: DateTime | null

  @column.dateTime()
  declare completedAt: DateTime | null

  @column.dateTime()
  declare breachedAt: DateTime | null

  @column()
  declare escalatedTo: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => CsmOlaPolicy, { foreignKey: 'olaPolicyId' })
  declare policy: BelongsTo<typeof CsmOlaPolicy>
}
