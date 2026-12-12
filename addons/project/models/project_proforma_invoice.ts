import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import ProjectContract from './project_contract.ts'
import Contact from '../../contacts/models/contact.ts'

export default class ProjectProformaInvoice extends BaseModel {
  static table = 'project_proforma_invoices'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare projectId: number

  @column()
  declare contractId: number | null

  @column()
  declare customerId: number | null

  @column()
  declare invoiceDate: string

  @column()
  declare dueDate: string | null

  @column()
  declare subtotalAmount: number

  @column()
  declare taxAmount: number

  @column()
  declare totalAmount: number

  @column()
  declare status: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Project, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => ProjectContract, { foreignKey: 'contractId' })
  declare contract: BelongsTo<typeof ProjectContract>

  @belongsTo(() => Contact, { foreignKey: 'customerId' })
  declare customer: BelongsTo<typeof Contact>
}
