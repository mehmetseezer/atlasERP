import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type EmploymentType,
  type EmployeeStatus,
  getEmployeeStatusMeta,
  getEmploymentTypeMeta,
} from '../constants.ts'
import HrDepartment from './hr_department.ts'
import HrLeave from './hr_leave.ts'

export default class HrEmployee extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'job_title' })
  declare jobTitle: string

  @column({ columnName: 'department_id' })
  declare departmentId: number | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column({ columnName: 'work_location' })
  declare workLocation: string | null

  @column({ columnName: 'employment_type' })
  declare employmentType: EmploymentType

  @column()
  declare status: EmployeeStatus

  @column({ columnName: 'hire_date' })
  declare hireDate: string | null

  @column({ columnName: 'base_salary' })
  declare baseSalary: number

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column()
  declare iban: string | null

  @column({ columnName: 'national_id' })
  declare nationalId: string | null

  @column({ columnName: 'manager_id' })
  declare managerId: number | null

  @column({ columnName: 'user_id' })
  declare userId: number | null

  @column({ columnName: 'birth_date' })
  declare birthDate: string | null

  @column({ columnName: 'emergency_contact' })
  declare emergencyContact: string | null

  @column({ columnName: 'termination_date' })
  declare terminationDate: string | null

  @column({ columnName: 'custom_fields' })
  declare customFields: string | null

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrDepartment, { foreignKey: 'departmentId' })
  declare department: BelongsTo<typeof HrDepartment>

  @belongsTo(() => HrEmployee, { foreignKey: 'managerId' })
  declare manager: BelongsTo<typeof HrEmployee>

  @hasMany(() => HrEmployee, { foreignKey: 'managerId' })
  declare subordinates: HasMany<typeof HrEmployee>

  @hasMany(() => HrLeave, { foreignKey: 'employeeId' })
  declare leaves: HasMany<typeof HrLeave>

  get parsedCustomFields(): Record<string, string> {
    if (!this.customFields) return {}
    try {
      const parsed = JSON.parse(this.customFields)
      return typeof parsed === 'object' && parsed !== null ? parsed : {}
    } catch {
      return {}
    }
  }

  /**
   * 🏷️ Durum meta verisi
   */
  get statusMeta() {
    return getEmployeeStatusMeta(this.status)
  }

  /**
   * 💼 İstihdam tipi meta verisi
   */
  get employmentTypeMeta() {
    return getEmploymentTypeMeta(this.employmentType)
  }
}
