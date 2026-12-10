import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import DiscussChannel from './discuss_channel.ts'

export default class DiscussMessage extends BaseModel {
  static table = 'discuss_messages'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'channel_id' })
  declare channelId: number

  @column({ columnName: 'sender_id' })
  declare senderId: number

  @column({ columnName: 'sender_name' })
  declare senderName: string

  @column()
  declare body: string

  @column({ columnName: 'reactions_json' })
  declare reactionsJson: string | null

  @column({ columnName: 'is_deleted', consume: (v) => Boolean(v) })
  declare isDeleted: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => DiscussChannel, { foreignKey: 'channelId' })
  declare channel: BelongsTo<typeof DiscussChannel>
}
