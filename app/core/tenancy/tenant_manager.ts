import crypto from 'node:crypto'
import { DateTime } from 'luxon'
import Tenant from '../../../addons/base/models/tenant.ts'
import Company from '../../../addons/base/models/company.ts'
import { licenseManager } from '../license/license_manager.ts'
import type { LicensePlan } from '../license/types.ts'
import type { CreateTenantDto } from './types.ts'
import { TenantNotFoundError } from './errors.ts'
import { tenantResolver } from './tenant_resolver.ts'

export class TenantManager {
  private activeTenant: Tenant | null = null

  /**
   * Create a new commercial tenant with an optional default company
   */
  async createTenant(data: CreateTenantDto): Promise<Tenant> {
    const uuid = crypto.randomUUID()
    const plan = data.plan || 'community'

    let trialEndsAt: DateTime | null = null
    if (typeof data.trialDays === 'number' && data.trialDays > 0) {
      trialEndsAt = DateTime.now().plus({ days: data.trialDays })
    }

    const tenant = await Tenant.create({
      uuid,
      name: data.name,
      slug: data.slug.toLowerCase().trim(),
      customDomain: data.customDomain ? data.customDomain.toLowerCase().trim() : null,
      plan,
      status: data.status || (trialEndsAt ? 'trial' : 'active'),
      databaseName: data.databaseName || null,
      schemaName: data.schemaName || null,
      maxUsers: data.maxUsers ?? (plan === 'enterprise' ? 100 : plan === 'pro' ? 25 : 5),
      maxCompanies: data.maxCompanies ?? (plan === 'enterprise' ? 10 : 1),
      trialEndsAt,
      subscriptionId: data.subscriptionId || null,
      settings: data.settings ? JSON.stringify(data.settings) : null,
    })

    // Create default primary company for this tenant
    const cleanPrefix = data.slug
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8)
    await Company.create({
      name: `${data.name} (Merkez)`,
      code: `${cleanPrefix || 'TENANT'}_${tenant.id}_MAIN`,
      isActive: true,
      tenantId: tenant.id,
    })

    tenantResolver.clearCache()
    return tenant
  }

  /**
   * Suspend a tenant account
   */
  async suspendTenant(slugOrId: string | number): Promise<Tenant> {
    const tenant = await this.findTenant(slugOrId)
    if (!tenant) {
      throw new TenantNotFoundError(String(slugOrId))
    }

    tenant.status = 'suspended'
    await tenant.save()
    tenantResolver.clearCache()
    return tenant
  }

  /**
   * Activate or reactivate a tenant account
   */
  async activateTenant(slugOrId: string | number): Promise<Tenant> {
    const tenant = await this.findTenant(slugOrId)
    if (!tenant) {
      throw new TenantNotFoundError(String(slugOrId))
    }

    tenant.status = 'active'
    await tenant.save()
    tenantResolver.clearCache()
    return tenant
  }

  /**
   * Upgrade or change a tenant's plan edition
   */
  async updatePlan(slugOrId: string | number, plan: LicensePlan): Promise<Tenant> {
    const tenant = await this.findTenant(slugOrId)
    if (!tenant) {
      throw new TenantNotFoundError(String(slugOrId))
    }

    tenant.plan = plan
    if (plan === 'enterprise') {
      tenant.maxUsers = Math.max(tenant.maxUsers, 100)
      tenant.maxCompanies = Math.max(tenant.maxCompanies, 10)
    } else if (plan === 'pro') {
      tenant.maxUsers = Math.max(tenant.maxUsers, 25)
      tenant.maxCompanies = Math.max(tenant.maxCompanies, 3)
    }

    await tenant.save()
    tenantResolver.clearCache()

    // If currently active in session/memory, re-sync license immediately
    if (this.activeTenant?.id === tenant.id) {
      this.setCurrentTenant(tenant)
    }

    return tenant
  }

  /**
   * Lookup tenant by slug or numeric ID
   */
  async findTenant(slugOrId: string | number): Promise<Tenant | null> {
    if (typeof slugOrId === 'number' || /^\d+$/.test(String(slugOrId))) {
      return Tenant.find(slugOrId)
    }
    return Tenant.query()
      .where('slug', String(slugOrId).toLowerCase())
      .orWhere('uuid', String(slugOrId))
      .first()
  }

  /**
   * List all registered tenants with companies preloaded
   */
  async listTenants(): Promise<Tenant[]> {
    return Tenant.query().preload('companies').orderBy('createdAt', 'desc')
  }

  /**
   * Set the active tenant context for the current request
   * and synchronize license engine with the tenant's plan
   */
  setCurrentTenant(tenant: Tenant | null): void {
    this.activeTenant = tenant
    if (tenant) {
      licenseManager.setActiveLicense(tenant.toLicense())
    } else {
      licenseManager.setActiveLicense(null)
    }
  }

  /**
   * Get the current active tenant
   */
  getCurrentTenant(): Tenant | null {
    return this.activeTenant
  }
}

export const tenantManager = new TenantManager()
export default tenantManager
