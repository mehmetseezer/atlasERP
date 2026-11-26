import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export type HrShiftType = 'day' | 'night' | 'hybrid' | 'remote' | 'flexible'

export default class HrShift extends BaseModel {
  static table = 'hr_shifts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string

  @column()
  declare startTime: string

  @column()
  declare endTime: string

  @column()
  declare breakMinutes: number

  @column()
  declare workDays: string

  @column()
  declare shiftType: HrShiftType

  @column()
  declare color: string

  @column({ consume: (v) => Boolean(v) })
  declare isActive: boolean

  @column()
  declare companyId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  get parsedWorkDays(): number[] {
    try {
      const arr = JSON.parse(this.workDays || '[1,2,3,4,5]')
      return Array.isArray(arr) ? arr : [1, 2, 3, 4, 5]
    } catch {
      return [1, 2, 3, 4, 5]
    }
  }
}
