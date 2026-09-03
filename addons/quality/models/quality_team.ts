import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class QualityTeam extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'IQC', 'IPQC', 'OQC'

  @column()
  declare name: string // 'Giriş Kalite Kontrol (IQC)'

  @column()
  declare leadName: string

  @column()
  declare email: string | null

  @column()
  declare color: string // '#06b6d4'

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
