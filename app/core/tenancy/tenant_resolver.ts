import type { HttpContext } from '@adonisjs/core/http'
import Tenant from '../../../addons/base/models/tenant.ts'
import type { ResolvedTenantContext } from './types.ts'

const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'mail',
  'static',
  'assets',
  'cdn',
  'localhost',
  '127',
])

export class TenantResolver {
  private cache = new Map<string, { tenant: Tenant; expiresAt: number }>()
  private cacheTtlMs = 60_000 // 1 minute in-memory cache

  /**
   * Resolve tenant using the priority pipeline:
   * 1. Header (x-tenant-id / x-tenant-slug)
   * 2. Custom Domain (e.g. erp.client.com)
   * 3. Subdomain (e.g. client.atlaserp.com)
   * 4. Query param (?tenant=client)
   * 5. Fallback Default Tenant
   */
  async resolve(ctx: HttpContext): Promise<ResolvedTenantContext | null> {
    const { request } = ctx

    // ── 1. Header Resolution ───────────────────────────────────────────
    const headerTenantId = request.header('x-tenant-id')
    if (headerTenantId) {
      const tenant = await this.findCached('uuid', headerTenantId, () =>
        Tenant.query()
          .where('uuid', headerTenantId)
          .orWhere('id', Number(headerTenantId) || 0)
          .first()
      )
      if (tenant) {
        return { tenant, strategy: 'header', resolvedIdentifier: headerTenantId }
      }
    }

    const headerSlug = request.header('x-tenant-slug')
    if (headerSlug) {
      const tenant = await this.findCached('slug', headerSlug, () =>
        Tenant.query().where('slug', headerSlug).first()
      )
      if (tenant) {
        return { tenant, strategy: 'header', resolvedIdentifier: headerSlug }
      }
    }

    // ── 2 & 3. Domain / Subdomain Resolution ────────────────────────────
    const hostname = request.hostname()?.toLowerCase().split(':')[0] || ''
    if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
      // 2. Custom domain lookup
      const customDomainTenant = await this.findCached('domain', hostname, () =>
        Tenant.query().where('customDomain', hostname).first()
      )
      if (customDomainTenant) {
        return {
          tenant: customDomainTenant,
          strategy: 'custom_domain',
          resolvedIdentifier: hostname,
        }
      }

      // 3. Subdomain lookup
      const parts = hostname.split('.')
      if (parts.length >= 2) {
        const potentialSubdomain = parts[0]
        if (!RESERVED_SUBDOMAINS.has(potentialSubdomain)) {
          const subdomainTenant = await this.findCached('slug', potentialSubdomain, () =>
            Tenant.query().where('slug', potentialSubdomain).first()
          )
          if (subdomainTenant) {
            return {
              tenant: subdomainTenant,
              strategy: 'subdomain',
              resolvedIdentifier: potentialSubdomain,
            }
          }
        }
      }
    }

    // ── 4. Query Parameter (Development & Previews) ────────────────────
    const querySlug = request.input('tenant') || request.input('tenant_slug')
    if (querySlug && typeof querySlug === 'string') {
      const tenant = await this.findCached('slug', querySlug, () =>
        Tenant.query().where('slug', querySlug).first()
      )
      if (tenant) {
        return { tenant, strategy: 'query', resolvedIdentifier: querySlug }
      }
    }

    // ── 5. Default Fallback (Single-Tenant / On-Premise) ────────────────
    const defaultTenant = await this.findCached('default', 'primary', () =>
      Tenant.query().where('slug', 'default').orWhere('id', 1).first()
    )
    if (defaultTenant) {
      return { tenant: defaultTenant, strategy: 'default', resolvedIdentifier: defaultTenant.slug }
    }

    return null
  }

  /**
   * Helper cache to reduce DB load on high request volume
   */
  private async findCached(
    prefix: string,
    key: string,
    loader: () => Promise<Tenant | null>
  ): Promise<Tenant | null> {
    const cacheKey = `${prefix}:${key}`
    const cached = this.cache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tenant
    }

    const item = await loader()
    if (item) {
      this.cache.set(cacheKey, { tenant: item, expiresAt: Date.now() + this.cacheTtlMs })
    }
    return item
  }

  /**
   * Clear in-memory cache upon tenant updates
   */
  clearCache(): void {
    this.cache.clear()
  }
}

export const tenantResolver = new TenantResolver()
