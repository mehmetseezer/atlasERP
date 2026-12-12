import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import Contact from '../../contacts/models/contact.ts'

export default class ProjectQuote extends BaseModel {
  static table = 'project_quotes'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column()
  declare customerId: number | null

  @column()
  declare projectId: number | null

  @column()
  declare billingMethod: string

  @column()
  declare estimatedCost: number

  @column()
  declare quotedAmount: number

  @column()
  declare expectedMarginPct: number

  @column()
  declare validUntil: string | null

  @column()
  declare status: string

  @column()
  declare convertedContractId: number | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Contact, { foreignKey: 'customerId' })
  declare customer: BelongsTo<typeof Contact>

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>
}
