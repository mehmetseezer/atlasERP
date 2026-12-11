import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { ContactDocumentType } from '../constants.ts'
import Contact from './contact.ts'

export default class ContactDocument extends BaseModel {
  static table = 'contact_documents'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'contact_id' })
  declare contactId: number

  @column({ columnName: 'document_type' })
  declare documentType: ContactDocumentType

  @column()
  declare title: string

  @column({ columnName: 'document_number' })
  declare documentNumber: string | null

  @column({ columnName: 'file_url' })
  declare fileUrl: string | null

  @column({ columnName: 'issue_date' })
  declare issueDate: string | null

  @column({ columnName: 'expiry_date' })
  declare expiryDate: string | null

  @column({ columnName: 'verification_status' })
  declare verificationStatus: 'pending' | 'verified' | 'expired' | 'rejected'

  @column({ columnName: 'uploaded_by' })
  declare uploadedBy: number | null

  @column()
  declare notes: string | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
