import crypto from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import type { LicensePlan, AtlasLicense } from '../../../app/core/license/types.ts'
import { licenseManager } from '../../../app/core/license/license_manager.ts'
import type { TenantStatus, TenantSettings } from '../../../app/core/tenancy/types.ts'
import Company from './company.ts'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'

export default class Tenant extends BaseModel {
  static table = 'tenants'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare uuid: string

  @column()
  declare name: string

  @column()
  declare slug: string

  @column({ columnName: 'custom_domain' })
  declare customDomain: string | null

  @column()
  declare plan: LicensePlan

  @column()
  declare status: TenantStatus

  @column({ columnName: 'database_name' })
  declare databaseName: string | null

  @column({ columnName: 'schema_name' })
  declare schemaName: string | null

  @column({ columnName: 'max_users' })
  declare maxUsers: number

  @column({ columnName: 'max_companies' })
  declare maxCompanies: number

  @column.dateTime({ columnName: 'trial_ends_at', consume: (v) => safeDateTime(v) })
  declare trialEndsAt: DateTime | null

  @column({ columnName: 'subscription_id' })
  declare subscriptionId: string | null

  @column()
  declare settings: string | null

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null

  @hasMany(() => Company, { foreignKey: 'tenantId' })
  declare companies: HasMany<typeof Company>

  /**
   * Check if tenant is fully active or in valid trial period
   */
  get isOperational(): boolean {
    if (this.status === 'active') return true
    if (this.status === 'trial') {
      return !this.isTrialExpired
    }
    return false
  }

  /**
   * Check whether trial period has expired
   */
  get isTrialExpired(): boolean {
    if (!this.trialEndsAt) return false
    return DateTime.now() > this.trialEndsAt
  }

  /**
   * Parse stored JSON settings safely
   */
  getSettings(): TenantSettings {
    if (!this.settings) return {}
    try {
      return JSON.parse(this.settings)
    } catch {
      return {}
    }
  }

  /**
   * Set JSON settings
   */
  setSettings(data: TenantSettings): void {
    this.settings = JSON.stringify(data)
  }

  /**
   * Convert tenant subscription into a cryptographically signed AtlasLicense
   */
  toLicense(): AtlasLicense {
    return licenseManager.generateLicense({
      tenantId: this.uuid,
      customerName: this.name,
      plan: this.plan,
      maxUsers: this.maxUsers,
      maxCompanies: this.maxCompanies,
      expiresAt: this.trialEndsAt ? this.trialEndsAt.toISO() : null,
      meta: {
        slug: this.slug,
        status: this.status,
        customDomain: this.customDomain,
      },
    })
  }

  /**
   * Hook to ensure UUID before creation
   */
  static beforeCreate(tenant: Tenant) {
    if (!tenant.uuid) {
      tenant.uuid = crypto.randomUUID()
    }
  }
}
