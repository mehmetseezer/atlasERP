import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import HrEmployee from './hr_employee.ts'

export default class HrExpense extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'EXP-2026-0001'

  @column()
  declare employeeId: number

  @column()
  declare date: string

  @column()
  declare category: 'travel' | 'meals' | 'accommodation' | 'supplies' | 'other'

  @column()
  declare name: string

  @column()
  declare amount: number

  @column()
  declare taxAmount: number

  @column()
  declare receiptRef: string | null

  @column()
  declare status: 'draft' | 'submitted' | 'approved' | 'paid' | 'rejected'

  @column()
  declare approvedBy: string | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => HrEmployee, {
    foreignKey: 'employeeId',
  })
  declare employee: BelongsTo<typeof HrEmployee>
}
