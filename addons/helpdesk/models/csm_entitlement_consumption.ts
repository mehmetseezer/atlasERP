import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class CsmEntitlementConsumption extends BaseModel {
  static table = 'csm_entitlement_consumptions'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare entitlementId: number

  @column()
  declare workItemId: number

  @column()
  declare idempotencyKey: string

  @column()
  declare unitsConsumed: number

  @column()
  declare reason: string

  @column()
  declare consumedBy: string

  @column.dateTime()
  declare consumedAt: DateTime
}
