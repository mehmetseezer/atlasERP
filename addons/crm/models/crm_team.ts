import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class CrmTeam extends BaseModel {
  static table = 'crm_teams'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column({ columnName: 'leader_name' })
  declare leaderName: string | null

  @column({ columnName: 'monthly_target' })
  declare monthlyTarget: number

  @column({ columnName: 'color_token' })
  declare colorToken: string

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get accentHex(): string {
    switch (this.colorToken) {
      case 'info':
        return '#5b5fc7'
      case 'success':
        return '#107c10'
      case 'warning':
        return '#d47500'
      case 'danger':
        return '#c50f1f'
      default:
        return '#0f6cbd'
    }
  }
}
