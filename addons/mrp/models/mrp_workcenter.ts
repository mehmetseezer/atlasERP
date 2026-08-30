import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import BomOperation from './bom_operation.ts'
import ManufacturingOrderOperation from './manufacturing_order_operation.ts'

export default class MrpWorkcenter extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare costPerHour: number

  @column()
  declare capacity: number

  @column()
  declare timeEfficiency: number

  @column()
  declare isActive: boolean

  @column()
  declare notes: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => BomOperation, {
    foreignKey: 'workcenterId',
  })
  declare operations: HasMany<typeof BomOperation>

  @hasMany(() => ManufacturingOrderOperation, {
    foreignKey: 'workcenterId',
  })
  declare moOperations: HasMany<typeof ManufacturingOrderOperation>
}
