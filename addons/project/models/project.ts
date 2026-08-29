import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Contact from '../../contacts/models/contact.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import ProjectTask from './project_task.ts'

export default class Project extends BaseModel {
  public static table = 'projects'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'manager_id' })
  declare managerId: number | null

  @column()
  declare status: 'planned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled'

  @column()
  declare priority: number // 1: Low, 2: Normal, 3: High, 4: Urgent

  @column()
  declare budget: number

  @column({ columnName: 'start_date' })
  declare startDate: string | null

  @column()
  declare deadline: string | null

  @column()
  declare description: string | null

  @column({
    prepare: (value: string[] | string | null) => {
      if (!value) return null
      return typeof value === 'string' ? value : JSON.stringify(value)
    },
    consume: (value: string | string[] | null) => {
      if (!value) return []
      if (Array.isArray(value)) return value
      try {
        return JSON.parse(value)
      } catch {
        return [value]
      }
    },
  })
  declare tags: string[]

  @column.dateTime({
    autoCreate: true,
    consume: (value) => {
      if (!value) return null
      if (typeof value === 'string') {
        const dt = DateTime.fromSQL(value)
        return dt.isValid ? dt : DateTime.fromISO(value)
      }
      return value
    },
  })
  declare createdAt: DateTime

  @column.dateTime({
    autoCreate: true,
    autoUpdate: true,
    consume: (value) => {
      if (!value) return null
      if (typeof value === 'string') {
        const dt = DateTime.fromSQL(value)
        return dt.isValid ? dt : DateTime.fromISO(value)
      }
      return value
    },
  })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, {
    foreignKey: 'contactId',
  })
  declare customer: BelongsTo<typeof Contact>

  @belongsTo(() => HrEmployee, {
    foreignKey: 'managerId',
  })
  declare manager: BelongsTo<typeof HrEmployee>

  @hasMany(() => ProjectTask, {
    foreignKey: 'projectId',
  })
  declare tasks: HasMany<typeof ProjectTask>
}
