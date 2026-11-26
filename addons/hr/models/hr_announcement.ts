import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrDepartment from './hr_department.ts'

export default class HrAnnouncement extends BaseModel {
  static table = 'hr_announcements'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare title: string

  @column()
  declare body: string

  @column()
  declare category: 'general' | 'policy' | 'event' | 'urgent'

  @column()
  declare departmentId: number | null

  @column({ consume: (v) => Boolean(v) })
  declare isPinned: boolean

  @column()
  declare publishedAt: string

  @column()
  declare createdBy: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrDepartment, { foreignKey: 'departmentId' })
  declare department: BelongsTo<typeof HrDepartment>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
