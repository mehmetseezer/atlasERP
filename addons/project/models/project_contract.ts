import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Project from './project.ts'
import Contact from '../../contacts/models/contact.ts'

export type ContractBillingMethod = 'time_and_material' | 'fixed_price'
export type ContractStatus = 'draft' | 'active' | 'on_hold' | 'closed'

export default class ProjectContract extends BaseModel {
  static table = 'project_contracts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column({ columnName: 'project_id' })
  declare projectId: number

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'billing_method' })
  declare billingMethod: ContractBillingMethod

  @column({ columnName: 'contract_value' })
  declare contractValue: number

  @column({ columnName: 'billed_amount' })
  declare billedAmount: number

  @column({ columnName: 'start_date' })
  declare startDate: string | null

  @column({ columnName: 'end_date' })
  declare endDate: string | null

  @column()
  declare status: ContractStatus

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare customer: BelongsTo<typeof Contact>

  get billingMethodLabel(): string {
    return this.billingMethod === 'fixed_price' ? 'Sabit Fiyat' : 'Zaman & Malzeme'
  }

  get remainingValue(): number {
    return Math.max(0, Number(this.contractValue || 0) - Number(this.billedAmount || 0))
  }

  get billedPct(): number {
    const val = Number(this.contractValue || 0)
    if (val <= 0) return 0
    return Math.min(100, Math.round((Number(this.billedAmount || 0) / val) * 100))
  }
}
