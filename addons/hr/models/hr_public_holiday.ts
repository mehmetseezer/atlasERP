import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class HrPublicHoliday extends BaseModel {
  static table = 'hr_public_holidays'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare holidayDate: string

  @column()
  declare year: number

  @column({ consume: (v) => Boolean(v) })
  declare isHalfDay: boolean

  @column({ consume: (v) => Boolean(v) })
  declare isRecurring: boolean

  @column()
  declare companyId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
