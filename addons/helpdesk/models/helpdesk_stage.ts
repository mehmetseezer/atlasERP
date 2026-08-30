import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import HelpdeskTicket from './helpdesk_ticket.ts'

export default class HelpdeskStage extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column()
  declare isCloseStage: boolean

  @column()
  declare color: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => HelpdeskTicket, {
    foreignKey: 'stageId',
  })
  declare tickets: HasMany<typeof HelpdeskTicket>
}
