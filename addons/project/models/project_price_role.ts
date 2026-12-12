import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class ProjectPriceRole extends BaseModel {
  static table = 'project_price_roles'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare roleName: string

  @column()
  declare category: string

  @column()
  declare costRate: number

  @column()
  declare salesRate: number

  @column()
  declare currency: string

  @column()
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
