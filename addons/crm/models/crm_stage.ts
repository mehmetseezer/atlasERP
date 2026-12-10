import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export type CrmStageColorToken = 'brand' | 'info' | 'warning' | 'success' | 'danger' | 'neutral'

export default class CrmStage extends BaseModel {
  static table = 'crm_stages'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare slug: string

  @column()
  declare name: string

  @column()
  declare sequence: number

  @column({ columnName: 'default_probability' })
  declare defaultProbability: number

  @column({ columnName: 'rotting_days' })
  declare rottingDays: number

  @column({ columnName: 'color_token' })
  declare colorToken: CrmStageColorToken | string

  @column({ columnName: 'is_won' })
  declare isWon: boolean

  @column({ columnName: 'is_lost' })
  declare isLost: boolean

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get isClosed(): boolean {
    return Boolean(this.isWon) || Boolean(this.isLost)
  }

  get dotHex(): string {
    switch (this.colorToken) {
      case 'info':
        return '#5b5fc7'
      case 'warning':
        return '#d47500'
      case 'success':
        return '#107c10'
      case 'danger':
        return '#c50f1f'
      case 'neutral':
        return '#616161'
      default:
        return '#0f6cbd'
    }
  }
}
