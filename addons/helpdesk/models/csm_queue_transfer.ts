import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import CsmQueue from './csm_queue.ts'

export default class CsmQueueTransfer extends BaseModel {
  static table = 'csm_queue_transfers'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare workItemId: number

  @column()
  declare fromQueueId: number | null

  @column()
  declare toQueueId: number

  @column()
  declare transferredBy: string

  @column()
  declare reason: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => CsmQueue, { foreignKey: 'fromQueueId' })
  declare fromQueue: BelongsTo<typeof CsmQueue>

  @belongsTo(() => CsmQueue, { foreignKey: 'toQueueId' })
  declare toQueue: BelongsTo<typeof CsmQueue>
}
