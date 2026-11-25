import { test } from '@japa/runner'
import { LicenseManager } from '../../app/core/license/license_manager.ts'
import {
  LicenseExpiredError,
  LicenseInvalidSignatureError,
  LicenseModuleRestrictedError,
  LicenseUserLimitExceededError,
} from '../../app/core/license/errors.ts'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../app/core/addons/manager.ts'

test.group('🏛️ Commercial Licensing & Module Gate Subsystem', (group) => {
  const secretKey = 'test-commercial-signing-secret-key-1234'
  let licenseMgr: LicenseManager

  group.each.setup(() => {
    licenseMgr = new LicenseManager(secretKey)
  })

  test('L1: Generates valid cryptographically signed licenses with canonical deterministic payload', ({
    assert,
  }) => {
    const license = licenseMgr.generateLicense(
      {
        customerName: 'Mega Endüstri A.Ş.',
        plan: 'pro',
        maxUsers: 15,
        maxCompanies: 2,
        expiresDays: 90,
      },
      secretKey
    )

    assert.equal(license.customerName, 'Mega Endüstri A.Ş.')
    assert.equal(license.plan, 'pro')
    assert.equal(license.limits.maxUsers, 15)
    assert.isTrue(licenseMgr.verifySignature(license, secretKey))
    assert.isTrue(license.allowedAddons.includes('stock'))
    assert.isFalse(license.allowedAddons.includes('mrp'))
  })

  test('L2: Tampered payload or modified fields trigger LicenseInvalidSignatureError', ({
    assert,
  }) => {
    const original = licenseMgr.generateLicense(
      {
        customerName: 'Küçük Atölye Ltd.',
        plan: 'community',
        maxUsers: 3,
      },
      secretKey
    )

    // Modifying any property must invalidate the cryptographic hash
    const tampered = {
      ...original,
      plan: 'enterprise' as const,
      limits: { ...original.limits, maxUsers: 999 },
    }
    assert.isFalse(licenseMgr.verifySignature(tampered, secretKey))

    assert.throws(() => licenseMgr.loadLicense(tampered, secretKey), LicenseInvalidSignatureError)
  })

  test('L3: Expired licenses are rejected and trigger LicenseExpiredError', ({ assert }) => {
    const pastDate = new Date(Date.now() - 1000 * 60 * 60 * 24 * 7).toISOString()
    const expired = licenseMgr.generateLicense(
      {
        customerName: 'Süresi Biten Müşteri A.Ş.',
        plan: 'starter',
        expiresAt: pastDate,
      },
      secretKey
    )

    assert.isTrue(licenseMgr.verifySignature(expired, secretKey))
    assert.throws(() => licenseMgr.loadLicense(expired, secretKey), LicenseExpiredError)
  })

  test('L4: Module Gate correctly restricts enterprise addons based on active subscription tier', ({
    assert,
  }) => {
    // 1. Community Plan: Core only
    const commLicense = licenseMgr.generateLicense(
      { customerName: 'Community User', plan: 'community' },
      secretKey
    )
    licenseMgr.loadLicense(commLicense, secretKey)

    assert.isTrue(licenseMgr.isAddonAllowed('base'))
    assert.isTrue(licenseMgr.isAddonAllowed('sales'))
    assert.isTrue(licenseMgr.isAddonAllowed('invoicing'))
    assert.isFalse(licenseMgr.isAddonAllowed('stock'))
    assert.isFalse(licenseMgr.isAddonAllowed('mrp'))
    assert.isFalse(licenseMgr.isAddonAllowed('quality'))

    // Assert throws upgrade error with proper minimum required plan
    try {
      licenseMgr.assertAddonAllowed('mrp')
      assert.fail('Should have thrown LicenseModuleRestrictedError')
    } catch (e: any) {
      assert.instanceOf(e, LicenseModuleRestrictedError)
      assert.equal(e.addonSlug, 'mrp')
      assert.equal(e.requiredPlan, 'enterprise')
    }

    // 2. Pro Plan: Stock & POS allowed, MRP still restricted
    const proLicense = licenseMgr.generateLicense(
      { customerName: 'Pro User', plan: 'pro' },
      secretKey
    )
    licenseMgr.loadLicense(proLicense, secretKey)

    assert.isTrue(licenseMgr.isAddonAllowed('stock'))
    assert.isTrue(licenseMgr.isAddonAllowed('pos'))
    assert.isFalse(licenseMgr.isAddonAllowed('mrp'))

    // 3. Enterprise Plan: All 15 modules unlocked
    const entLicense = licenseMgr.generateLicense(
      { customerName: 'Enterprise Client', plan: 'enterprise' },
      secretKey
    )
    licenseMgr.loadLicense(entLicense, secretKey)

    assert.isTrue(licenseMgr.isAddonAllowed('stock'))
    assert.isTrue(licenseMgr.isAddonAllowed('mrp'))
    assert.isTrue(licenseMgr.isAddonAllowed('quality'))
  })

  test('L5: Active user concurrency limits throw LicenseUserLimitExceededError when quota exceeded', ({
    assert,
  }) => {
    const license = licenseMgr.generateLicense(
      { customerName: 'Kota Testi A.Ş.', plan: 'starter', maxUsers: 5 },
      secretKey
    )
    licenseMgr.loadLicense(license, secretKey)

    // 5 users is allowed
    assert.doesNotThrow(() => licenseMgr.assertUserLimit(5))

    // 6 users exceeds limit
    assert.throws(() => licenseMgr.assertUserLimit(6), LicenseUserLimitExceededError)
  })

  test('L6: Integration with AddonManager routes guards unauthorized addons at runtime', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager

    // Set active license to Community
    const commLicense = licenseMgr.generateLicense(
      { customerName: 'Community Route Test', plan: 'community' },
      secretKey
    )
    licenseMgr.loadLicense(commLicense, secretKey)
    const { licenseManager: runtimeMgr } = await import('../../app/core/license/license_manager.ts')
    runtimeMgr.setActiveLicense(commLicense)

    // Route to sales is allowed
    const salesCheck = addonManager.isRouteAllowed('/sales')
    assert.isTrue(salesCheck.allowed)

    // Route to mrp is blocked with unlicensed reason
    const mrpCheck = addonManager.isRouteAllowed('/mrp/orders')
    assert.isFalse(mrpCheck.allowed)
    assert.equal(mrpCheck.reason, 'unlicensed')
    assert.equal(mrpCheck.requiredPlan, 'enterprise')

    // Reset runtime back to enterprise for other tests
    const fullLicense = licenseMgr.generateLicense(
      { customerName: 'Full Access', plan: 'enterprise' },
      secretKey
    )
    runtimeMgr.setActiveLicense(fullLicense)
    const mrpCheckAfterUpgrade = addonManager.isRouteAllowed('/mrp/orders')
    assert.isTrue(mrpCheckAfterUpgrade.allowed)
  })
})
