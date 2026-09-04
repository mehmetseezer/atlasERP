import { BaseModel, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import {
  type StockLocationType,
  getStockLocationTypeMeta,
} from '../constants.ts'

export default class StockLocation extends BaseModel {
  static table = 'stock_locations'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare code: string

  @column()
  declare type: StockLocationType

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column()
  declare active: boolean

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime

  /**
   * 🏷️ Domain Computed Getters
   */
  get typeMeta() {
    return getStockLocationTypeMeta(this.type)
  }
}
