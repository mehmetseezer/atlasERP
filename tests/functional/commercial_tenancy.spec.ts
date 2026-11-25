import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import Tenant from '../../addons/base/models/tenant.ts'
import Company from '../../addons/base/models/company.ts'
import { tenantManager } from '../../app/core/tenancy/tenant_manager.ts'
import { tenantResolver } from '../../app/core/tenancy/tenant_resolver.ts'
import { licenseManager } from '../../app/core/license/license_manager.ts'
import { TenantSuspendedError, TenantTrialExpiredError } from '../../app/core/tenancy/errors.ts'
import TenantContextMiddleware from '../../app/middleware/tenant_context_middleware.ts'

test.group('🏛️ Commercial Multi-Tenancy & Tenant Isolation Subsystem', (group) => {
  group.each.setup(() => {
    tenantResolver.clearCache()
    tenantManager.setCurrentTenant(null)
  })

  test('T1: Creates tenant with unique UUID and auto-creates default tenant company', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Test Holding ${unique}`,
      slug: `holding-${unique}`,
      plan: 'pro',
      maxUsers: 20,
      maxCompanies: 3,
    })

    assert.isNotNull(tenant.id)
    assert.isNotNull(tenant.uuid)
    assert.equal(tenant.plan, 'pro')
    assert.equal(tenant.status, 'active')

    // Verify company linkage
    const company = await Company.query().where('tenantId', tenant.id).first()
    assert.isNotNull(company)
    assert.include(company!.name, 'Merkez')
    assert.equal(company!.tenantId, tenant.id)
  })

  test('T2: TenantResolver accurately resolves tenant via custom headers (x-tenant-slug and x-tenant-id)', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Header Client ${unique}`,
      slug: `hdr-${unique}`,
      plan: 'starter',
    })

    // 1. Resolve by x-tenant-slug
    const mockCtxSlug: any = {
      request: {
        header: (name: string) => (name.toLowerCase() === 'x-tenant-slug' ? tenant.slug : null),
        hostname: () => 'api.atlaserp.com',
        input: () => null,
        url: () => '/sales/orders',
      },
    }
    const resolvedBySlug = await tenantResolver.resolve(mockCtxSlug)
    assert.isNotNull(resolvedBySlug)
    assert.equal(resolvedBySlug!.tenant.id, tenant.id)
    assert.equal(resolvedBySlug!.strategy, 'header')

    // 2. Resolve by x-tenant-id (UUID)
    const mockCtxUuid: any = {
      request: {
        header: (name: string) => (name.toLowerCase() === 'x-tenant-id' ? tenant.uuid : null),
        hostname: () => 'api.atlaserp.com',
        input: () => null,
        url: () => '/sales/orders',
      },
    }
    const resolvedByUuid = await tenantResolver.resolve(mockCtxUuid)
    assert.isNotNull(resolvedByUuid)
    assert.equal(resolvedByUuid!.tenant.id, tenant.id)
  })

  test('T3: TenantResolver accurately resolves tenant via Subdomain and Custom Domain', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Domain Client ${unique}`,
      slug: `sub-${unique}`,
      customDomain: `erp.custom-${unique}.com`,
      plan: 'pro',
    })

    // 1. Resolve by subdomain: sub-xxx.atlaserp.com
    const mockSubdomainCtx: any = {
      request: {
        header: () => null,
        hostname: () => `${tenant.slug}.atlaserp.com`,
        input: () => null,
        url: () => '/dashboard',
      },
    }
    const resSub = await tenantResolver.resolve(mockSubdomainCtx)
    assert.isNotNull(resSub)
    assert.equal(resSub!.tenant.id, tenant.id)
    assert.equal(resSub!.strategy, 'subdomain')

    // 2. Resolve by custom domain: erp.custom-xxx.com
    const mockCustomCtx: any = {
      request: {
        header: () => null,
        hostname: () => tenant.customDomain,
        input: () => null,
        url: () => '/dashboard',
      },
    }
    const resCustom = await tenantResolver.resolve(mockCustomCtx)
    assert.isNotNull(resCustom)
    assert.equal(resCustom!.tenant.id, tenant.id)
    assert.equal(resCustom!.strategy, 'custom_domain')
  })

  test('T4: Suspended tenant requests are blocked with TenantSuspendedError', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tenant = await tenantManager.createTenant({
      name: `Suspended Client ${unique}`,
      slug: `susp-${unique}`,
      plan: 'pro',
    })

    // Suspend tenant
    await tenantManager.suspendTenant(tenant.slug)
    const middleware = new TenantContextMiddleware()

    const mockCtx: any = {
      request: {
        header: (name: string) => (name.toLowerCase() === 'x-tenant-slug' ? tenant.slug : null),
        hostname: () => 'localhost',
        input: () => null,
        url: () => '/dashboard',
      },
      response: {
        status: (code: number) => ({ json: (d: any) => ({ code, ...d }) }),
      },
    }

    let nextCalled = false
    await assert.rejects(async () => {
      await middleware.handle(mockCtx, async () => {
        nextCalled = true
      })
    }, TenantSuspendedError)

    assert.isFalse(nextCalled)
  })

  test('T5: Expired trial tenant is blocked with TenantTrialExpiredError', async ({ assert }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const pastDate = DateTime.now().minus({ days: 2 })

    const tenant = await Tenant.create({
      uuid: `uuid-${unique}`,
      name: `Trial Expired ${unique}`,
      slug: `trial-${unique}`,
      plan: 'pro',
      status: 'trial',
      trialEndsAt: pastDate,
      maxUsers: 5,
      maxCompanies: 1,
    })

    const middleware = new TenantContextMiddleware()
    const mockCtx: any = {
      request: {
        header: (name: string) => (name.toLowerCase() === 'x-tenant-slug' ? tenant.slug : null),
        hostname: () => 'localhost',
        input: () => null,
        url: () => '/dashboard',
      },
      response: {
        status: (code: number) => ({ json: (d: any) => ({ code, ...d }) }),
      },
    }

    let nextCalled = false
    await assert.rejects(async () => {
      await middleware.handle(mockCtx, async () => {
        nextCalled = true
      })
    }, TenantTrialExpiredError)

    assert.isFalse(nextCalled)
  })

  test('T6: Tenant context dynamically synchronizes LicenseManager with tenant subscription plan', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`

    // Create a starter tenant
    const starterTenant = await tenantManager.createTenant({
      name: `Starter Co ${unique}`,
      slug: `start-${unique}`,
      plan: 'starter',
    })

    // Create an enterprise tenant
    const entTenant = await tenantManager.createTenant({
      name: `Enterprise Co ${unique}`,
      slug: `ent-${unique}`,
      plan: 'enterprise',
    })

    // 1. Switch to Starter Tenant
    tenantManager.setCurrentTenant(starterTenant)
    assert.equal(licenseManager.getLicense().plan, 'starter')
    assert.isTrue(licenseManager.isAddonAllowed('sales'))
    assert.isTrue(licenseManager.isAddonAllowed('crm'))
    assert.isFalse(licenseManager.isAddonAllowed('mrp')) // MRP blocked in starter

    // 2. Switch to Enterprise Tenant
    tenantManager.setCurrentTenant(entTenant)
    assert.equal(licenseManager.getLicense().plan, 'enterprise')
    assert.isTrue(licenseManager.isAddonAllowed('mrp')) // MRP allowed in enterprise
    assert.isTrue(licenseManager.isAddonAllowed('quality'))

    // 3. Upgrade Starter to Enterprise dynamically
    const upgradedTenant = await tenantManager.updatePlan(starterTenant.slug, 'enterprise')
    tenantManager.setCurrentTenant(upgradedTenant)
    assert.equal(licenseManager.getLicense().plan, 'enterprise')
    assert.isTrue(licenseManager.isAddonAllowed('mrp'))
  })
})
