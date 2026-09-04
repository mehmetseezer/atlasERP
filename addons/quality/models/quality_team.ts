import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class QualityTeam extends BaseModel {
  static table = 'quality_teams'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'IQC', 'IPQC', 'OQC'

  @column()
  declare name: string // 'Giriş Kalite Kontrol (IQC)'

  @column({ columnName: 'lead_name' })
  declare leadName: string

  @column()
  declare email: string | null

  @column()
  declare color: string // '#06b6d4'

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
