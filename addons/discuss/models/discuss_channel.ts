import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import DiscussMember from './discuss_member.ts'
import DiscussMessage from './discuss_message.ts'

export default class DiscussChannel extends BaseModel {
  static table = 'discuss_channels'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare slug: string

  @column()
  declare type: 'channel' | 'direct'

  @column()
  declare description: string | null

  @column({ columnName: 'is_private' })
  declare isPrivate: boolean

  @column({ columnName: 'created_by' })
  declare createdBy: number | null

  @column.dateTime({ columnName: 'last_message_at', consume: (v) => safeDateTime(v) })
  declare lastMessageAt: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => DiscussMember, { foreignKey: 'channelId' })
  declare members: HasMany<typeof DiscussMember>

  @hasMany(() => DiscussMessage, { foreignKey: 'channelId' })
  declare messages: HasMany<typeof DiscussMessage>
}
