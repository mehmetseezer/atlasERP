import { test } from '@japa/runner'
import PermissionMiddleware from '../../app/middleware/permission_middleware.ts'
import { authorization } from '../../app/core/security/authorization_service.ts'
import { securitySynchronizer } from '../../app/core/security/security_synchronizer.ts'
import {
  AuthenticationError,
  PermissionDeniedError,
  UserInactiveError,
} from '../../app/core/security/errors.ts'
import User from '../../addons/base/models/user.ts'
import Company from '../../addons/base/models/company.ts'
import Role from '../../addons/base/models/role.ts'
import UserRole from '../../addons/base/models/user_role.ts'
import salesPermissions from '../../addons/sales/security/permissions.ts'

test.group('HTTP RBAC & PermissionMiddleware Enforcement', (group) => {
  let companyA: Company
  let companyB: Company
  let viewerUser: User
  let noRoleUser: User
  let superUser: User

  group.setup(async () => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    companyA = await Company.create({
      name: `RBAC Co A ${suffix}`,
      code: `RBACA_${suffix}`,
      isActive: true,
    })
    companyB = await Company.create({
      name: `RBAC Co B ${suffix}`,
      code: `RBACB_${suffix}`,
      isActive: true,
    })

    await securitySynchronizer.syncPermissions('sales', salesPermissions)
    await securitySynchronizer.syncRoles('sales', [
      {
        code: `sales_viewer_${suffix}`,
        name: 'Sales Viewer',
        permissions: ['sales.order.read'],
      },
    ])

    const viewerRole = await Role.findByOrFail('code', `sales_viewer_${suffix}`)

    viewerUser = await User.create({
      fullName: 'Sales Viewer User',
      email: `viewer_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: false,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    await UserRole.create({
      userId: viewerUser.id,
      roleId: viewerRole.id,
      companyId: companyA.id,
    })

    noRoleUser = await User.create({
      fullName: 'No Role User',
      email: `norole_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: false,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    superUser = await User.create({
      fullName: 'Super Admin',
      email: `super_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: true,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    authorization.clearCache()
  })

  function buildMockHttpCtx(user: User | null, activeCompanyId?: number | null) {
    return {
      auth: { user },
      activeCompanyId,
      request: {
        method: () => 'POST',
        url: () => '/sales/1/confirm',
      },
    } as any
  }

  test('R1: Unauthenticated user receives AuthenticationError (401)', async ({ assert }) => {
    const mw = new PermissionMiddleware()
    const ctx = buildMockHttpCtx(null)

    await assert.rejects(
      () => mw.handle(ctx, async () => {}, 'sales.order.read'),
      AuthenticationError
    )
  })

  test('R2: User without assigned roles is denied with PermissionDeniedError (403)', async ({
    assert,
  }) => {
    const mw = new PermissionMiddleware()
    const ctx = buildMockHttpCtx(noRoleUser, companyA.id)

    for (const perm of [
      'sales.order.confirm',
      'invoicing.invoice.create',
      'hr.payroll.compute',
      'base.system.manage',
    ]) {
      await assert.rejects(() => mw.handle(ctx, async () => {}, perm), PermissionDeniedError)
    }
  })

  test('R3: User with sales.order.read passes read/view OR-check but is blocked from confirm', async ({
    assert,
  }) => {
    const mw = new PermissionMiddleware()
    const ctx = buildMockHttpCtx(viewerUser, companyA.id)

    let nextCalled = false
    await mw.handle(ctx, async () => {
      nextCalled = true
    }, ['sales.order.read', 'sales.order.view'])

    assert.isTrue(nextCalled)
    assert.equal(ctx.executionContext.companyId, companyA.id)

    // Confirm must be rejected
    await assert.rejects(
      () => mw.handle(ctx, async () => {}, 'sales.order.confirm'),
      PermissionDeniedError
    )
  })

  test('R4: Company-scoped role does NOT grant access in another company context', async ({
    assert,
  }) => {
    const mw = new PermissionMiddleware()
    const ctxInCompanyB = buildMockHttpCtx(viewerUser, companyB.id)

    await assert.rejects(
      () => mw.handle(ctxInCompanyB, async () => {}, ['sales.order.read', 'sales.order.view']),
      PermissionDeniedError
    )
  })

  test('R5: Suspended/inactive user is blocked with UserInactiveError (403)', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const suspendedUser = await User.create({
      fullName: 'Suspended User',
      email: `suspended_${suffix}@atlas.test`,
      password: 'Password123!',
      isSuperuser: true,
      status: 'suspended',
      defaultCompanyId: companyA.id,
    })

    const mw = new PermissionMiddleware()
    const ctx = buildMockHttpCtx(suspendedUser, companyA.id)

    await assert.rejects(
      () => mw.handle(ctx, async () => {}, 'sales.order.read'),
      UserInactiveError
    )
  })

  test('R6: Superuser bypasses RBAC checks and attaches ExecutionContext', async ({ assert }) => {
    const mw = new PermissionMiddleware()
    const ctx = buildMockHttpCtx(superUser, companyB.id)

    let nextCalled = false
    await mw.handle(
      ctx,
      async () => {
        nextCalled = true
      },
      'base.system.manage'
    )

    assert.isTrue(nextCalled)
    assert.equal(ctx.executionContext.userId, superUser.id)
    assert.equal(ctx.executionContext.companyId, companyB.id)
  })
})
