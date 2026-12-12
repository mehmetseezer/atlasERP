import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import HelpdeskTicket from './helpdesk_ticket.ts'

export type CsmTicketType = 'question' | 'incident' | 'problem' | 'task'

export default class CsmTicketProfile extends BaseModel {
  static table = 'csm_ticket_profiles'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'work_item_id' })
  declare workItemId: number

  @column({ columnName: 'ticket_type' })
  declare ticketType: CsmTicketType

  @column({ columnName: 'tags_json' })
  declare tagsJson: string

  @column({ columnName: 'cc_emails_json' })
  declare ccEmailsJson: string

  @column({ columnName: 'custom_fields_json' })
  declare customFieldsJson: string

  @column({ columnName: 'via_channel' })
  declare viaChannel: string

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HelpdeskTicket, { foreignKey: 'workItemId' })
  declare workItem: BelongsTo<typeof HelpdeskTicket>

  get tags(): string[] {
    try {
      const parsed = JSON.parse(this.tagsJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}
