import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'

export default class CsmFollower extends BaseModel {
  static table = 'csm_followers'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_id' })
  declare workItemId: number

  @column({ columnName: 'follower_name' })
  declare followerName: string

  @column({ columnName: 'follower_email' })
  declare followerEmail: string | null

  @column({ columnName: 'follower_type' })
  declare followerType: 'agent' | 'customer'

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'workItemId' })
  declare workItem: BelongsTo<typeof HelpdeskTicket>
}
