import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export type HrDocumentCategory =
  | 'id_card'
  | 'diploma'
  | 'health_report'
  | 'sgk_entry'
  | 'contract'
  | 'kvkk'
  | 'certificate'
  | 'other'

export default class HrDocument extends BaseModel {
  static table = 'hr_documents'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare employeeId: number

  @column()
  declare category: HrDocumentCategory

  @column()
  declare title: string

  @column()
  declare fileName: string | null

  @column()
  declare filePath: string | null

  @column()
  declare mimeType: string | null

  @column()
  declare fileSize: number | null

  @column()
  declare issueDate: string | null

  @column()
  declare expiryDate: string | null

  @column()
  declare notes: string | null

  @column()
  declare uploadedBy: string | null

  @column()
  declare companyId: number | null

  @belongsTo(() => HrEmployee, { foreignKey: 'employeeId' })
  declare employee: BelongsTo<typeof HrEmployee>

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  get expiryStatus(): 'expired' | 'expiring_soon' | 'valid' {
    if (!this.expiryDate) return 'valid'
    const today = DateTime.now().startOf('day')
    const exp = DateTime.fromISO(this.expiryDate).startOf('day')
    if (!exp.isValid) return 'valid'
    const diffDays = exp.diff(today, 'days').days
    if (diffDays < 0) return 'expired'
    if (diffDays <= 30) return 'expiring_soon'
    return 'valid'
  }
}
