import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Contact from '../../contacts/models/contact.ts'

export type CsmEntitlementStatus = 'draft' | 'active' | 'expired' | 'cancelled'
export type CsmSupportLevel = 'standard' | 'premium' | 'enterprise'
export type CsmQuotaType = 'cases' | 'hours' | 'unlimited'
export type CsmMissingEntitlementPolicy = 'warn' | 'restrict' | 'require_approval'

export default class CsmEntitlement extends BaseModel {
  static table = 'csm_entitlements'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare code: string

  @column()
  declare name: string

  @column()
  declare customerId: number

  @column()
  declare contractNumber: string | null

  @column()
  declare startDate: string

  @column()
  declare endDate: string

  @column()
  declare status: CsmEntitlementStatus

  @column()
  declare supportLevel: CsmSupportLevel

  @column()
  declare coveredProductsJson: string

  @column()
  declare coveredAssetsJson: string

  @column()
  declare includedChannelsJson: string

  @column()
  declare priorityEntitlement: string | null

  @column()
  declare quotaType: CsmQuotaType

  @column()
  declare totalQuota: number

  @column()
  declare remainingQuota: number

  @column()
  declare missingPolicy: CsmMissingEntitlementPolicy

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Contact, { foreignKey: 'customerId' })
  declare customer: BelongsTo<typeof Contact>

  get includedChannels(): string[] {
    try {
      const parsed = JSON.parse(this.includedChannelsJson || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}
