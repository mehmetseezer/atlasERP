import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from './project.ts'
import Contact from '../../contacts/models/contact.ts'

export default class ProjectSubcontract extends BaseModel {
  static table = 'project_subcontracts'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare title: string

  @column()
  declare projectId: number

  @column()
  declare vendorId: number | null

  @column()
  declare contractType: string

  @column()
  declare contractValue: number

  @column()
  declare spentAmount: number

  @column()
  declare startDate: string | null

  @column()
  declare endDate: string | null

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

  @belongsTo(() => Contact, { foreignKey: 'vendorId' })
  declare vendor: BelongsTo<typeof Contact>
}
