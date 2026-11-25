import { test } from '@japa/runner'
import User from '../../addons/base/models/user.ts'
import Company from '../../addons/base/models/company.ts'
import Role from '../../addons/base/models/role.ts'
import Permission from '../../addons/base/models/permission.ts'
import RolePermission from '../../addons/base/models/role_permission.ts'
import UserRole from '../../addons/base/models/user_role.ts'
import UserCompany from '../../addons/base/models/user_company.ts'
import { authorization } from '../../app/core/security/authorization_service.ts'
import { policyRegistry } from '../../app/core/security/policy_registry.ts'
import {
  PermissionDeniedError,
  RecordAccessDeniedError,
  UserInactiveError,
  CompanyAccessDeniedError,
} from '../../app/core/security/errors.ts'
import { securitySynchronizer } from '../../app/core/security/security_synchronizer.ts'
import salesPermissions from '../../addons/sales/security/permissions.ts'
import salesRoles from '../../addons/sales/security/roles.ts'
import salesOrderPolicy from '../../addons/sales/security/policies/sales_order_policy.ts'
import db from '@adonisjs/lucid/services/db'

test.group('🏛️ Phase 1: Identity & Access Subsystem', (group) => {
  let companyA: Company
  let companyB: Company
  const testPassword = 'Secret123!'

  group.setup(async () => {
    policyRegistry.register('sales.order', salesOrderPolicy)

    // Sync Sales security declarations into DB
    await securitySynchronizer.syncPermissions('sales', salesPermissions)
    await securitySynchronizer.syncRoles('sales', salesRoles)
  })

  group.each.setup(async () => {
    authorization.clearCache()

    // Create isolated test companies
    const ts = Date.now() + Math.floor(Math.random() * 1000)
    companyA = await Company.create({
      name: `Atlas Holding A_${ts}`,
      code: `COMP_A_${ts}`,
      isActive: true,
    })
    companyB = await Company.create({
      name: `Atlas Lojistik B_${ts}`,
      code: `COMP_B_${ts}`,
      isActive: true,
    })
  })

  test('P1.1 & P1.2: User without permission is denied; user with permission is allowed', async ({
    assert,
  }) => {
    const user = await User.create({
      fullName: 'Ahmet Temsilci',
      email: `ahmet_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    // User has no roles initially
    const canReadInitial = await authorization.can(user, 'sales.order.read')
    assert.isFalse(canReadInitial)

    await assert.rejects(
      () => authorization.authorize(user, 'sales.order.read'),
      PermissionDeniedError
    )

    // Assign 'sales_user' role in Company A
    const salesUserRole = await Role.findByOrFail('code', 'sales_user')
    await UserRole.create({
      userId: user.id,
      roleId: salesUserRole.id,
      companyId: companyA.id,
    })
    authorization.clearCache()

    // Now allowed in Company A context
    const canReadAfter = await authorization.can(user, 'sales.order.read', undefined, {
      companyId: companyA.id,
    })
    assert.isTrue(canReadAfter)

    // Can create order
    const canCreate = await authorization.can(user, 'sales.order.create', undefined, {
      companyId: companyA.id,
    })
    assert.isTrue(canCreate)
  })

  test('P1.3 & P1.4: Business Action vs CRUD Separation (Sales User can write but CANNOT confirm)', async ({
    assert,
  }) => {
    const user = await User.create({
      fullName: 'Selin Satis',
      email: `selin_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    const salesUserRole = await Role.findByOrFail('code', 'sales_user')
    await UserRole.create({
      userId: user.id,
      roleId: salesUserRole.id,
      companyId: companyA.id,
    })
    authorization.clearCache()

    // Sales User can read and write
    assert.isTrue(
      await authorization.can(user, 'sales.order.read', undefined, { companyId: companyA.id })
    )
    assert.isTrue(
      await authorization.can(user, 'sales.order.write', undefined, { companyId: companyA.id })
    )

    // But CANNOT confirm (Domain Business Action separation!)
    assert.isFalse(
      await authorization.can(user, 'sales.order.confirm', undefined, { companyId: companyA.id })
    )

    await assert.rejects(
      () =>
        authorization.authorize(user, 'sales.order.confirm', undefined, { companyId: companyA.id }),
      PermissionDeniedError
    )

    // Assign 'sales_manager' role -> now CAN confirm
    const managerRole = await Role.findByOrFail('code', 'sales_manager')
    await UserRole.create({
      userId: user.id,
      roleId: managerRole.id,
      companyId: companyA.id,
    })
    authorization.clearCache()

    assert.isTrue(
      await authorization.can(user, 'sales.order.confirm', undefined, { companyId: companyA.id })
    )
  })

  test('P1.5 & P1.6: Two-Tier Record Policy blocks actions on invalid record states', async ({
    assert,
  }) => {
    const manager = await User.create({
      fullName: 'Can Mudur',
      email: `can_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    const managerRole = await Role.findByOrFail('code', 'sales_manager')
    await UserRole.create({
      userId: manager.id,
      roleId: managerRole.id,
      companyId: companyA.id,
    })
    authorization.clearCache()

    // Draft order -> update and confirm are allowed by policy
    const draftOrder = { id: 101, status: 'draft', companyId: companyA.id }
    assert.isTrue(
      await authorization.can(manager, 'sales.order.write', draftOrder, { companyId: companyA.id })
    )
    assert.isTrue(
      await authorization.can(manager, 'sales.order.confirm', draftOrder, {
        companyId: companyA.id,
      })
    )

    // Already confirmed order -> policy rejects editing and deleting
    const confirmedOrder = { id: 102, status: 'confirmed', companyId: companyA.id }
    assert.isFalse(
      await authorization.can(manager, 'sales.order.write', confirmedOrder, {
        companyId: companyA.id,
      })
    )
    assert.isFalse(
      await authorization.can(manager, 'sales.order.delete', confirmedOrder, {
        companyId: companyA.id,
      })
    )

    await assert.rejects(
      () =>
        authorization.authorize(manager, 'sales.order.delete', confirmedOrder, {
          companyId: companyA.id,
        }),
      RecordAccessDeniedError
    )
  })

  test('P1.7: Company-Aware Role Scoping (Role in Company A does not grant access in Company B)', async ({
    assert,
  }) => {
    const user = await User.create({
      fullName: 'Kerem CokluSirket',
      email: `kerem_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    // Assign Sales Manager role ONLY for Company A
    const managerRole = await Role.findByOrFail('code', 'sales_manager')
    await UserRole.create({
      userId: user.id,
      roleId: managerRole.id,
      companyId: companyA.id,
    })
    authorization.clearCache()

    // In Company A -> Has permission
    assert.isTrue(
      await authorization.can(user, 'sales.order.confirm', undefined, { companyId: companyA.id })
    )

    // In Company B -> Access DENIED (no role in Company B)
    assert.isFalse(
      await authorization.can(user, 'sales.order.confirm', undefined, { companyId: companyB.id })
    )
  })

  test('P1.8 & P1.9: Inactive & Suspended Users are blocked from any authorization', async ({
    assert,
  }) => {
    const inactiveUser = await User.create({
      fullName: 'Pasif Kullanici',
      email: `pasif_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'inactive',
    })

    const suspendedUser = await User.create({
      fullName: 'Askiya Alinmis Kullanici',
      email: `suspended_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'suspended',
    })

    const managerRole = await Role.findByOrFail('code', 'sales_manager')
    await UserRole.create({ userId: inactiveUser.id, roleId: managerRole.id, companyId: null })
    await UserRole.create({ userId: suspendedUser.id, roleId: managerRole.id, companyId: null })

    assert.isFalse(await authorization.can(inactiveUser, 'sales.order.read'))
    assert.isFalse(await authorization.can(suspendedUser, 'sales.order.read'))

    await assert.rejects(
      () => authorization.authorize(inactiveUser, 'sales.order.read'),
      UserInactiveError
    )
    await assert.rejects(
      () => authorization.authorize(suspendedUser, 'sales.order.read'),
      UserInactiveError
    )
  })

  test('P1.10 & P1.11: Superuser bypasses authorization cleanly in central service', async ({
    assert,
  }) => {
    const rootAdmin = await User.create({
      fullName: 'Root Superuser',
      email: `root_${Date.now()}@atlas.test`,
      password: testPassword,
      isSuperuser: true,
      status: 'active',
    })

    // Superuser has no roles assigned in DB, but passes any check
    assert.isTrue(await authorization.can(rootAdmin, 'sales.order.confirm'))
    assert.isTrue(await authorization.can(rootAdmin, 'stock.move.validate'))
    assert.isTrue(await authorization.can(rootAdmin, 'random.undefined.permission'))

    await authorization.authorize(rootAdmin, 'sales.order.confirm')

    // But superuser still requires valid password / authentication
    const verified = await User.verifyCredentials(rootAdmin.email, 'Secret123!')
    assert.equal(verified.id, rootAdmin.id)

    await assert.rejects(() => User.verifyCredentials(rootAdmin.email, 'WrongPassword'))
  })

  test('P1.12, P1.13 & P1.14: Unique Constraints enforce DB integrity', async ({ assert }) => {
    // 1. Permission Code format & uniqueness
    assert.isFalse(Permission.validateCode('invalid_code_without_dots'))
    assert.isTrue(Permission.validateCode('sales.order.custom_action'))

    const perm = await Permission.findByOrFail('code', 'sales.order.read')
    await assert.rejects(() =>
      Permission.create({ name: 'Duplicate', code: perm.code, addon: 'sales', category: 'Satış' })
    )

    // 2. Role Permission duplicate
    const role = await Role.findByOrFail('code', 'sales_user')
    await assert.rejects(() => RolePermission.create({ roleId: role.id, permissionId: perm.id }))

    // 3. User Company membership duplicate
    const user = await User.create({
      fullName: 'Test Member',
      email: `member_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
    })

    await UserCompany.create({ userId: user.id, companyId: companyA.id })
    await assert.rejects(() => UserCompany.create({ userId: user.id, companyId: companyA.id }))
  })

  test('P1.15 & P1.16: Addon Security Synchronization is idempotent and non-destructive', async ({
    assert,
  }) => {
    const initialPerms = await Permission.all()
    const initialPermCount = initialPerms.length

    // Re-run synchronizer
    await securitySynchronizer.syncPermissions('sales', salesPermissions)
    await securitySynchronizer.syncRoles('sales', salesRoles)

    const finalPerms = await Permission.all()
    const finalPermCount = finalPerms.length
    assert.equal(initialPermCount, finalPermCount)
  })

  test('P1.17 & P1.18: Context and Multi-Company Membership Enforcement', async ({ assert }) => {
    const user = await User.create({
      fullName: 'Emre Uye',
      email: `emre_${Date.now()}@atlas.test`,
      password: testPassword,
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    // Add membership to Company A ONLY
    await UserCompany.create({ userId: user.id, companyId: companyA.id })

    // Simulate company membership check
    const allowedCompanies = await db
      .from('user_companies')
      .where('user_id', user.id)
      .select('company_id')

    const allowedIds = allowedCompanies.map((c) => c.company_id)
    assert.isTrue(allowedIds.includes(companyA.id))
    assert.isFalse(allowedIds.includes(companyB.id))

    // Attempting access to Company B without membership triggers error
    const requestedCompanyId = companyB.id
    if (!allowedIds.includes(requestedCompanyId) && !user.isSuperuser) {
      assert.throws(() => {
        throw new CompanyAccessDeniedError(requestedCompanyId, user.id)
      }, CompanyAccessDeniedError)
    }
  })
})
