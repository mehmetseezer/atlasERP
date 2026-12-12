import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import { type ProjectStatus, getProjectStatusMeta, getPriorityMeta } from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import ProjectTask from './project_task.ts'
import ProjectTimesheet from './project_timesheet.ts'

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
  declare status: ProjectStatus

  @column({ columnName: 'program_id' })
  declare programId: number | null

  @column()
  declare category: string

  @column({ columnName: 'lifecycle_stage' })
  declare lifecycleStage: string

  @column({ columnName: 'company_id' })
  declare companyId: number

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

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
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

  @hasMany(() => ProjectTimesheet, {
    foreignKey: 'projectId',
  })
  declare timesheets: HasMany<typeof ProjectTimesheet>

  /**
   * 🏷️ Statü Meta (SSOT)
   */
  get statusMeta() {
    return getProjectStatusMeta(this.status)
  }

  /**
   * ⚡ Öncelik Meta (SSOT)
   */
  get priorityMeta() {
    return getPriorityMeta(this.priority)
  }

  /**
   * 💰 Formatlanmış Bütçe (₺)
   */
  get formattedBudget(): string {
    return `₺${Number(this.budget || 0).toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  /**
   * 📊 Toplam Görev Sayısı
   */
  get totalTasksCount(): number {
    return this.tasks?.length || 0
  }

  /**
   * ✅ Tamamlanan Görev Sayısı
   */
  get completedTasksCount(): number {
    return this.tasks?.filter((t) => t.stage === 'done' || t.isCompleted).length || 0
  }

  /**
   * 📈 Proje İlerleme Yüzdesi
   */
  get progressPercentage(): number {
    const total = this.totalTasksCount
    if (total === 0) return this.status === 'completed' ? 100 : 0
    return Math.round((this.completedTasksCount / total) * 100)
  }
}
