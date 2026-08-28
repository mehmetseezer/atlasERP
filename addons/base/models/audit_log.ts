import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class AuditLog extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare entityType: string // 'sales_order', 'product', 'contact', 'stock_move'

  @column()
  declare entityId: number

  @column()
  declare action: string // 'create', 'update', 'confirm', 'cancel', 'delete'

  @column()
  declare summary: string

  @column()
  declare details: string | null

  @column()
  declare author: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
