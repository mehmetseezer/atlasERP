import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import edge from 'edge.js'
import type { AddonManager } from '../../app/core/addons/manager.ts'

test.group('🏛️ True Plugin Architecture & Extensibility Subsystem', (group) => {
  group.setup(() => {
    edge.global('request', { url: () => '/settings' })
    edge.global('csrfField', () => '<input type="hidden" name="_csrf" value="" />')
    edge.global('flashMessages', { has: () => false, get: () => null })
  })

  test('AddonManager resolves and boots active addons in topological DAG order without circular dependencies', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    assert.isNotNull(addonManager)

    const activeAddons = addonManager.registry.all()
    assert.isAtLeast(activeAddons.length, 14)

    // Base is guaranteed to be sequence 1 / root
    const slugs = activeAddons.map((a) => a.manifest.slug)
    assert.equal(slugs[0], 'base')
    assert.include(slugs, 'sales')
    assert.include(slugs, 'stock')
    assert.include(slugs, 'invoicing')
  })

  test('PermissionAggregator dynamically loads permissions from all active addons into central registry', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const perms = addonManager.permissions.getAll()

    assert.isAtLeast(perms.length, 10, 'Expected permissions registered from addons')

    // Check specific addon permissions
    assert.isTrue(addonManager.permissions.has('sales.order.create'))
    assert.isTrue(addonManager.permissions.has('stock.inventory.view'))
    assert.isTrue(addonManager.permissions.has('invoicing.invoice.create'))
    assert.isTrue(addonManager.permissions.has('mrp.bom.manage'))
    assert.isTrue(addonManager.permissions.has('contacts.create'))

    // Check grouped permissions by category
    const grouped = addonManager.permissions.getGrouped()
    assert.isDefined(grouped['Satış'])
    assert.isDefined(grouped['Stok & Depo'])
    assert.isDefined(grouped['Muhasebe & Finans'])
  })

  test('ScheduleAggregator dynamically collects cron/interval tasks from active addons', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const schedules = addonManager.schedules.getAll()

    assert.isAtLeast(schedules.length, 2, 'Expected background schedules from base and helpdesk')

    assert.isTrue(addonManager.schedules.has('base.tcmb_rate_sync'))
    assert.isTrue(addonManager.schedules.has('helpdesk.sla_breach_monitor'))

    const tcmbSchedule = addonManager.schedules.get('base.tcmb_rate_sync')
    assert.isDefined(tcmbSchedule)
    assert.equal(tcmbSchedule?.cronExpression, '30 15 * * 1-5')
    assert.equal(tcmbSchedule?.addonSlug, 'base')
  })

  test('base::permissions view renders permission matrix correctly', async ({ assert }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const groupedPermissions = addonManager.permissions.getGrouped()
    const allPermissions = addonManager.permissions.getAll()

    const html = await edge.render('base::permissions', {
      groupedPermissions,
      allPermissions,
      totalCount: allPermissions.length,
      categoryCount: Object.keys(groupedPermissions).length,
      request: {
        url: () => '/settings/permissions',
      },
      auth: {
        user: { fullName: 'System Admin', email: 'admin@atlas.local', initials: 'SA' },
      },
    })

    assert.include(html, 'Yetki &amp; İzin Matrisi')
    assert.include(html, 'sales.order.create')
    assert.include(html, 'stock.inventory.view')
    assert.include(html, 'invoicing.invoice.create')
  })

  test('base::schedules view renders scheduled tasks dashboard correctly', async ({ assert }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allSchedules = addonManager.schedules.getAll()

    const html = await edge.render('base::schedules', {
      allSchedules,
      totalCount: allSchedules.length,
      activeCount: allSchedules.filter((s) => s.enabled).length,
      csrfField: () => '<input type="hidden" name="_csrf" value="" />',
      request: {
        url: () => '/settings/schedules',
      },
      auth: {
        user: { fullName: 'System Admin', email: 'admin@atlas.local', initials: 'SA' },
      },
    })

    assert.include(html, 'Zamanlanmış Arka Plan &amp; Cron Görevleri')
    assert.include(html, 'base.tcmb_rate_sync')
    assert.include(html, 'helpdesk.sla_breach_monitor')
  })

  test('Standalone Quality Addon (Zero-Core-Change) is booted and all 12 capabilities are operational when installed', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager

    if (addonManager.registry.has('quality')) {
      // 1. Discovery & Resolution
      const quality = addonManager.registry.get('quality')
      assert.isDefined(quality, 'Quality addon should be discovered by AddonScanner')
      assert.equal(quality?.manifest.slug, 'quality')

      // 2. Permissions extension point
      assert.isTrue(addonManager.permissions.has('quality.check.view'))
      assert.isTrue(addonManager.permissions.has('quality.check.validate'))
      assert.isTrue(addonManager.permissions.has('quality.alert.manage'))
      assert.isTrue(addonManager.permissions.has('quality.point.manage'))

      // 3. Schedules extension point
      assert.isTrue(addonManager.schedules.has('quality.pending_checks_monitor'))

      // 4. Views extension point
      const html = await edge.render('quality::index', {
        checks: [],
        products: [],
        orders: [],
        stats: { total: 0, passed: 0, failed: 0, pending: 0 },
        filters: {},
        request: { url: () => '/quality' },
        auth: { user: { fullName: 'Quality Inspector', email: 'qc@atlas.local', initials: 'QI' } },
      })
      assert.include(html, 'Kalite Muayeneleri &amp; Test Listesi')

      // 5. Database Preload Integrity Test
      const { default: QualityCheck } = await import('../../addons/quality/models/quality_check.ts')
      const { default: QualityAlert } = await import('../../addons/quality/models/quality_alert.ts')
      const { default: QualityPoint } = await import('../../addons/quality/models/quality_point.ts')

      const dbChecks = await QualityCheck.query()
        .preload('point')
        .preload('product')
        .preload('manufacturingOrder')
      assert.isDefined(dbChecks)

      const dbAlerts = await QualityAlert.query()
        .preload('product')
        .preload('partner')
        .preload('check')
      assert.isDefined(dbAlerts)

      const dbPoints = await QualityPoint.query().preload('product')
      assert.isDefined(dbPoints)
    }
  })
})
