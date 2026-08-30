import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class MailSetting extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare smtpHost: string | null

  @column()
  declare smtpPort: number

  @column()
  declare smtpUser: string | null

  @column()
  declare smtpPassword: string | null

  @column()
  declare smtpSecure: boolean

  @column()
  declare fromEmail: string

  @column()
  declare fromName: string

  @column()
  declare autoEmailInvoice: boolean

  @column()
  declare autoEmailSaleOrder: boolean

  @column()
  declare autoEmailPurchaseOrder: boolean

  @column()
  declare autoEmailHelpdesk: boolean

  @column()
  declare autoEmailLeaves: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
