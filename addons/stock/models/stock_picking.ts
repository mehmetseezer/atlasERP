import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Company from '../../base/models/company.ts'
import Partner from '../../base/models/partner.ts'
import StockLocation from './stock_location.ts'
import StockMove from './stock_move.ts'
import StockMoveLine from './stock_move_line.ts'

export type PickingState = 'draft' | 'confirmed' | 'assigned' | 'done' | 'cancelled'
export type PickingType = 'outgoing' | 'incoming' | 'internal'

export default class StockPicking extends BaseModel {
  static table = 'stock_pickings'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column()
  declare origin: string | null

  @column({ columnName: 'picking_type' })
  declare pickingType: PickingType

  @column({ columnName: 'partner_id' })
  declare partnerId: number | null

  @column({ columnName: 'location_id' })
  declare locationId: number

  @column({ columnName: 'location_dest_id' })
  declare locationDestId: number

  @column()
  declare state: PickingState

  @column.dateTime({ columnName: 'date_done', consume: (v) => safeDateTime(v) })
  declare dateDone: DateTime | null

  @column()
  declare version: number

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Partner, { foreignKey: 'partnerId' })
  declare partner: BelongsTo<typeof Partner>

  @belongsTo(() => StockLocation, { foreignKey: 'locationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'locationDestId' })
  declare locationDest: BelongsTo<typeof StockLocation>

  @hasMany(() => StockMove, { foreignKey: 'pickingId' })
  declare moves: HasMany<typeof StockMove>

  @hasMany(() => StockMoveLine, { foreignKey: 'pickingId' })
  declare moveLines: HasMany<typeof StockMoveLine>

  get isDone(): boolean {
    return this.state === 'done'
  }

  get isAssigned(): boolean {
    return this.state === 'assigned'
  }

  get isCancelled(): boolean {
    return this.state === 'cancelled'
  }
}
