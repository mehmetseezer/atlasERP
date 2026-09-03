import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import QualityCheck from './quality_check.ts'

export default class QualityAlert extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QA-2026-0001'

  @column()
  declare title: string

  @column({ columnName: 'check_id' })
  declare checkId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column({ columnName: 'partner_id' })
  declare partnerId: number | null // Tedarikçi veya Müşteri

  @column()
  declare priority: number // 1=Low, 2=Normal, 3=Urgent

  @column()
  declare stage: 'new' | 'in_progress' | 'root_cause' | 'action_taken' | 'solved'

  @column({ columnName: 'root_cause_type' })
  declare rootCauseType: 'supplier' | 'machine' | 'operator' | 'design' | 'material' | 'process'

  @column({ columnName: 'root_cause' })
  declare rootCause: string | null

  @column({ columnName: 'action_plan' })
  declare actionPlan: string | null // DÖF / Önleyici Faaliyet Planı

  @column()
  declare author: string

  @column({ columnName: 'assigned_to' })
  declare assignedTo: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Contact, {
    foreignKey: 'partnerId',
  })
  declare partner: BelongsTo<typeof Contact>

  @belongsTo(() => QualityCheck, {
    foreignKey: 'checkId',
  })
  declare check: BelongsTo<typeof QualityCheck>
}
