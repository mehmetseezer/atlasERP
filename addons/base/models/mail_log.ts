import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { MailStatus } from '../constants.ts'

export default class MailLog extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare toEmail: string

  @column()
  declare toName: string | null

  @column()
  declare subject: string

  @column()
  declare bodyHtml: string

  @column()
  declare eventType: string

  @column()
  declare entityType: string | null

  @column()
  declare entityId: number | null

  @column()
  declare status: MailStatus

  @column()
  declare errorMessage: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
