import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'

export type CsmMessageVisibility = 'public' | 'internal' | 'side_conversation'
export type CsmMessageSenderType = 'agent' | 'customer' | 'system'

export default class CsmMessage extends BaseModel {
  static table = 'csm_messages'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_id' })
  declare workItemId: number

  @column()
  declare visibility: CsmMessageVisibility

  @column({ columnName: 'sender_type' })
  declare senderType: CsmMessageSenderType

  @column({ columnName: 'sender_id' })
  declare senderId: number | null

  @column({ columnName: 'sender_name' })
  declare senderName: string

  @column()
  declare body: string

  @column({ columnName: 'recipient_label' })
  declare recipientLabel: string | null

  @column({ columnName: 'attachment_name' })
  declare attachmentName: string | null

  @column({ columnName: 'attachment_path' })
  declare attachmentPath: string | null

  @column({ columnName: 'attachment_mime' })
  declare attachmentMime: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'workItemId' })
  declare workItem: BelongsTo<typeof HelpdeskTicket>
}
