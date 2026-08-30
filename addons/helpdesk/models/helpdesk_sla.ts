import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import HelpdeskTicket from './helpdesk_ticket.ts'

export default class HelpdeskSla extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare priority: string

  @column()
  declare targetResponseHours: number

  @column()
  declare targetResolveHours: number

  @column()
  declare description: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => HelpdeskTicket, {
    foreignKey: 'slaId',
  })
  declare tickets: HasMany<typeof HelpdeskTicket>
}
