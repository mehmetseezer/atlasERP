import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../app/core/addons/manager.ts'

test.group('🏛️ True Plugin Architecture & Extensibility Subsystem', () => {
  test('AddonManager resolves and boots active addons in topological DAG order without circular dependencies', async ({ assert }) => {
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

  test('PermissionAggregator dynamically loads permissions from all active addons into central registry', async ({ assert }) => {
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

  test('ScheduleAggregator dynamically collects cron/interval tasks from active addons', async ({ assert }) => {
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
})
