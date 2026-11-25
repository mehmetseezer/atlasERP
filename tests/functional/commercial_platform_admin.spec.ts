import { test } from '@japa/runner'
import PlatformAdminMiddleware from '../../app/middleware/platform_admin_middleware.ts'
import PlatformAdminController from '../../addons/platform_admin/controllers/platform_admin_controller.ts'
import { AuthenticationError, AuthorizationDeniedError } from '../../app/core/security/errors.ts'
import User from '../../addons/base/models/user.ts'
import Company from '../../addons/base/models/company.ts'
import Tenant from '../../addons/base/models/tenant.ts'

test.group('Commercial Platform Admin Addon (System 5)', () => {
  test('PA1: PlatformAdminMiddleware denies unauthenticated and non-superuser accounts', async ({
    assert,
  }) => {
    const mw = new PlatformAdminMiddleware()
    await assert.rejects(
      () => mw.handle({ auth: { user: null } } as any, async () => {}),
      AuthenticationError
    )

    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const company = await Company.create({
      name: `PA Co ${suffix}`,
      code: `PAC_${suffix}`,
      isActive: true,
    })
    const regularUser = await User.create({
      fullName: 'Standard User',
      email: `std_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: false,
      status: 'active',
      defaultCompanyId: company.id,
    })

    await assert.rejects(
      () => mw.handle({ auth: { user: regularUser } } as any, async () => {}),
      AuthorizationDeniedError
    )
  })

  test('PA2: PlatformAdminController creates, upgrades, suspends and reactivates a tenant', async ({
    assert,
  }) => {
    const controller = new PlatformAdminController()
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const slug = `pa-${suffix}`

    let createdPayload: any = null
    await controller.store({
      request: {
        input: (k: string) => ({ name: `PA Tenant ${suffix}`, slug, plan: 'starter' })[k],
        header: () => 'application/json',
      },
      response: {
        status: () => ({
          json: (body: any) => {
            createdPayload = body
            return body
          },
        }),
      },
      session: { flash: () => {} },
    } as any)

    assert.isNotNull(createdPayload?.tenant)
    const tenantId = createdPayload.tenant.id

    // Upgrade plan to enterprise
    await controller.updatePlan({
      params: { id: tenantId },
      request: {
        input: () => 'enterprise',
        header: () => 'application/json',
      },
      response: { json: (b: any) => b },
      session: { flash: () => {} },
    } as any)

    let tenant = await Tenant.findOrFail(tenantId)
    assert.equal(tenant.plan, 'enterprise')

    // Suspend
    await controller.suspend({
      params: { id: tenantId },
      request: { header: () => 'application/json' },
      response: { json: (b: any) => b },
      session: { flash: () => {} },
    } as any)
    await tenant.refresh()
    assert.equal(tenant.status, 'suspended')

    // Reactivate
    await controller.activate({
      params: { id: tenantId },
      request: { header: () => 'application/json' },
      response: { json: (b: any) => b },
      session: { flash: () => {} },
    } as any)
    await tenant.refresh()
    assert.equal(tenant.status, 'active')
  })

  test('PA3: PlatformAdminController.index returns paginated tenant list via core pagination', async ({
    assert,
  }) => {
    const controller = new PlatformAdminController()
    let jsonResult: any = null

    await controller.index({
      request: {
        input: (k: string, def?: any) => (k === 'page' ? 1 : k === 'perPage' ? 5 : (def ?? '')),
        header: () => 'application/json',
      },
      response: {
        json: (body: any) => {
          jsonResult = body
          return body
        },
      },
      view: { render: () => '' },
    } as any)

    assert.isArray(jsonResult.data)
    assert.isAtMost(jsonResult.data.length, 5)
    assert.equal(jsonResult.meta.perPage, 5)
  })
})
