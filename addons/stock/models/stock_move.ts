import { BaseModel, column, belongsTo, hasMany, beforeSave } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import Company from '../../base/models/company.ts'
import StockLocation from './stock_location.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Uom from '../../product/models/uom.ts'
import StockPicking from './stock_picking.ts'
import StockMoveLine from './stock_move_line.ts'
import StockReservation from './stock_reservation.ts'

export type MoveState = 'draft' | 'waiting' | 'confirmed' | 'assigned' | 'done' | 'cancelled'

export default class StockMove extends BaseModel {
  static table = 'stock_moves'

  @beforeSave()
  static async syncLegacyColumns(move: StockMove) {
    if (move.state && !move.status) {
      move.status = move.state as any
    } else if (move.status && !move.state) {
      move.state = move.status as any
    }
    if (move.productUomQty && !move.quantity) {
      move.quantity = move.productUomQty
    } else if (move.quantity && !move.productUomQty) {
      move.productUomQty = move.quantity
    }
  }

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reference: string

  get name(): string {
    return this.reference
  }
  set name(val: string) {
    this.reference = val
  }

  @column({ columnName: 'company_id' })
  declare companyId: number

  @column({ columnName: 'picking_id' })
  declare pickingId: number | null

  @column({ columnName: 'product_id' })
  declare productId: number

  @column({ columnName: 'product_name' })
  declare productName: string

  @column({ columnName: 'product_uom_qty' })
  declare productUomQty: number

  @column({ columnName: 'quantity_done' })
  declare quantityDone: number

  @column()
  declare quantity: number

  @column({ columnName: 'product_uom' })
  declare productUom: number | null

  @column({ columnName: 'source_location_id' })
  declare sourceLocationId: number

  @column({ columnName: 'destination_location_id' })
  declare destinationLocationId: number

  get locationId(): number {
    return this.sourceLocationId
  }
  set locationId(value: number) {
    this.sourceLocationId = value
  }

  get locationDestId(): number {
    return this.destinationLocationId
  }
  set locationDestId(value: number) {
    this.destinationLocationId = value
  }

  @column()
  declare state: MoveState

  @column()
  declare status: string

  @column({ columnName: 'lot_id' })
  declare lotId: number | null

  @column({ columnName: 'lot_name' })
  declare lotName: string | null

  @column()
  declare version: number

  @column.dateTime({ columnName: 'scheduled_date', consume: (v) => safeDateTime(v) })
  declare scheduledDate: DateTime | null

  @column.dateTime({ columnName: 'done_date', consume: (v) => safeDateTime(v) })
  declare doneDate: DateTime | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company, { foreignKey: 'companyId' })
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => StockPicking, { foreignKey: 'pickingId' })
  declare picking: BelongsTo<typeof StockPicking>

  @belongsTo(() => ProductTemplate, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof ProductTemplate>

  @belongsTo(() => Uom, { foreignKey: 'productUom' })
  declare uom: BelongsTo<typeof Uom>

  @belongsTo(() => StockLocation, { foreignKey: 'sourceLocationId' })
  declare location: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'destinationLocationId' })
  declare locationDest: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'sourceLocationId' })
  declare sourceLocation: BelongsTo<typeof StockLocation>

  @belongsTo(() => StockLocation, { foreignKey: 'destinationLocationId' })
  declare destinationLocation: BelongsTo<typeof StockLocation>

  @hasMany(() => StockMoveLine, { foreignKey: 'moveId' })
  declare moveLines: HasMany<typeof StockMoveLine>

  @hasMany(() => StockReservation, { foreignKey: 'stockMoveId' })
  declare reservations: HasMany<typeof StockReservation>

  get isDone(): boolean {
    return this.state === 'done' || this.status === 'done'
  }

  get isAssigned(): boolean {
    return this.state === 'assigned' || this.status === 'assigned'
  }

  get isCancelled(): boolean {
    return this.state === 'cancelled' || this.status === 'cancelled'
  }
}
