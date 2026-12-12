import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export interface WbsTemplateNode {
  wbsCode: string
  title: string
  roleName: string
  estimatedHours: number
  isMilestone?: boolean
}

export default class ProjectTemplate extends BaseModel {
  static table = 'project_templates'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare category: string

  @column({ columnName: 'default_billing_type' })
  declare defaultBillingType: string

  @column({ columnName: 'default_budget' })
  declare defaultBudget: number

  @column({ columnName: 'wbs_template_json' })
  declare wbsTemplateJson: string | null

  @column()
  declare description: string | null

  @column({ columnName: 'is_active' })
  declare isActive: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  get parsedWbsNodes(): WbsTemplateNode[] {
    if (!this.wbsTemplateJson) return []
    try {
      const parsed = JSON.parse(this.wbsTemplateJson)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}
