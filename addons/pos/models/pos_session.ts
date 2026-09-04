import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import PosOrder from './pos_order.ts'
import type { PosSessionStatus } from '../constants.ts'

export default class PosSession extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string // 'POS/2026/0001'

  @column()
  declare cashierName: string

  @column()
  declare openingCash: number

  @column()
  declare closingCash: number

  @column()
  declare totalSales: number

  @column()
  declare status: PosSessionStatus

  @column.dateTime()
  declare openedAt: DateTime

  @column.dateTime()
  declare closedAt: DateTime | null

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => PosOrder, {
    foreignKey: 'sessionId',
  })
  declare orders: HasMany<typeof PosOrder>
}
