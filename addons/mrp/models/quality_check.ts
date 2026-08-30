import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from './manufacturing_order.ts'
import MrpWorkcenter from './mrp_workcenter.ts'

export default class QualityCheck extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string // 'QC-2026-0001'

  @column()
  declare productId: number

  @column()
  declare moId: number | null

  @column()
  declare workcenterId: number | null

  @column()
  declare title: string

  @column()
  declare testType: 'pass_fail' | 'measure'

  @column()
  declare normValue: string | null

  @column()
  declare actualValue: string | null

  @column()
  declare status: 'none' | 'pass' | 'fail'

  @column()
  declare inspectorName: string

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ProductTemplate, {
    foreignKey: 'productId',
  })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => ManufacturingOrder, {
    foreignKey: 'moId',
  })
  declare manufacturingOrder: BelongsTo<typeof ManufacturingOrder>

  @belongsTo(() => MrpWorkcenter, {
    foreignKey: 'workcenterId',
  })
  declare workcenter: BelongsTo<typeof MrpWorkcenter>
}
