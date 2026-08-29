import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type { CrmStage } from '../constants.ts'
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../../sales/models/sales_order.ts'

export default class CrmLead extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'contact_id' })
  declare contactId: number | null

  @column({ columnName: 'partner_name' })
  declare partnerName: string | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column({ columnName: 'expected_revenue' })
  declare expectedRevenue: number

  @column()
  declare probability: number // %

  @column()
  declare stage: CrmStage

  @column({ columnName: 'closing_date' })
  declare closingDate: string | null

  @column()
  declare priority: number // 1, 2, 3

  @column({ columnName: 'sales_order_id' })
  declare salesOrderId: number | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, { foreignKey: 'contactId' })
  declare contact: BelongsTo<typeof Contact>

  @belongsTo(() => SalesOrder, { foreignKey: 'salesOrderId' })
  declare salesOrder: BelongsTo<typeof SalesOrder>
}
