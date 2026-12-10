import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import CrmLead from './crm_lead.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class CrmLeadLine extends BaseModel {
  static table = 'crm_lead_lines'

  @column({ isPrimary: true })
  declare id: number

  @column({ columnName: 'lead_id' })
  declare leadId: number

  @column({ columnName: 'product_id' })
  declare productId: number | null

  @column()
  declare description: string

  @column()
  declare quantity: number

  @column({ columnName: 'unit_price' })
  declare unitPrice: number

  @column({ columnName: 'discount_rate' })
  declare discountRate: number

  @column()
  declare subtotal: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => CrmLead, { foreignKey: 'leadId' })
  declare lead: BelongsTo<typeof CrmLead>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>
}
