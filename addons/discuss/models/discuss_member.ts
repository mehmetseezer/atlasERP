import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import DiscussChannel from './discuss_channel.ts'

export default class DiscussMember extends BaseModel {
  static table = 'discuss_members'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'channel_id' })
  declare channelId: number

  @column({ columnName: 'user_id' })
  declare userId: number

  @column({ columnName: 'last_read_message_id' })
  declare lastReadMessageId: number

  @column({ columnName: 'is_muted', consume: (v) => Boolean(v) })
  declare isMuted: boolean

  @column({ columnName: 'is_archived', consume: (v) => Boolean(v) })
  declare isArchived: boolean

  @column({ columnName: 'is_pinned', consume: (v) => Boolean(v) })
  declare isPinned: boolean

  @column({ columnName: 'cleared_before_message_id' })
  declare clearedBeforeMessageId: number

  @column({ columnName: 'is_hidden', consume: (v) => Boolean(v) })
  declare isHidden: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @belongsTo(() => DiscussChannel, { foreignKey: 'channelId' })
  declare channel: BelongsTo<typeof DiscussChannel>
}
