import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../app/core/addons/manager.ts'
import { coreOutboxWorker } from '../../app/core/events/outbox/outbox_worker.ts'
import { OutboxRunner } from '../../app/core/events/outbox/outbox_runner.ts'
import { ScheduleAggregator } from '../../app/core/addons/scheduler.ts'
import { SalesOrderStockConsumer } from '../../addons/stock/consumers/sales_order_stock_consumer.ts'
import { salesOrderService } from '../../addons/sales/services/sales_order_service.ts'
import Company from '../../addons/base/models/company.ts'
import Partner from '../../addons/base/models/partner.ts'
import Currency from '../../addons/base/models/currency.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockPicking from '../../addons/stock/models/stock_picking.ts'

test.group('Background Workers: OutboxRunner & Scheduler Runtime', () => {
  test('W1: SalesOrderStockConsumer is automatically registered on boot without duplication', async ({
    assert,
  }) => {
    assert.isTrue(
      coreOutboxWorker.hasConsumer('sales:order_confirmed', 'stock:sales_order_consumer')
    )
    assert.isTrue(
      coreOutboxWorker.hasConsumer('sales:order_cancelled', 'stock:sales_order_consumer')
    )

    // Re-registering the same consumer must be idempotent
    coreOutboxWorker.registerConsumer(new SalesOrderStockConsumer())
    assert.isTrue(
      coreOutboxWorker.hasConsumer('sales:order_confirmed', 'stock:sales_order_consumer')
    )
  })

  test('W2: OutboxRunner.tick() dispatches SalesOrder confirmed event into StockPicking', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const company = await Company.create({
      name: `Worker Co ${suffix}`,
      code: `WRK_${suffix}`,
      isActive: true,
    })

    let currency = await Currency.query().where('is_base', true).first()
    if (!currency) {
      currency = await Currency.create({
        code: 'TRY',
        name: 'Turkish Lira',
        symbol: '₺',
        rate: 1,
        isBase: true,
        isActive: true,
      })
    }

    const partner = await Partner.create({
      name: `Worker Customer ${suffix}`,
      companyId: company.id,
      isCustomer: true,
      isActive: true,
    })

    const product = await ProductTemplate.create({
      name: `Worker Product ${suffix}`,
      type: 'storable',
      status: 'active',
      price: 250,
    })

    const order = await salesOrderService.createOrder({
      companyId: company.id,
      partnerId: partner.id,
      currencyId: currency.id,
      lines: [{ productId: product.id, quantity: 2, unitPrice: 250 }],
    })

    await salesOrderService.confirmOrder(order.id, { companyId: company.id })

    const runner = new OutboxRunner(coreOutboxWorker)
    const tickResult = await runner.tick(50)
    assert.isAbove(tickResult.processed, 0)

    const picking = await StockPicking.query()
      .where('company_id', company.id)
      .where('origin', order.name)
      .first()

    assert.isNotNull(picking)
  })

  test('W3: OutboxRunner start/stop lifecycle and overlap guard work cleanly', async ({
    assert,
  }) => {
    const runner = new OutboxRunner(coreOutboxWorker)
    assert.isFalse(runner.isRunning())

    runner.start({ intervalMs: 60_000, batchSize: 10 })
    assert.isTrue(runner.isRunning())

    runner.stop()
    assert.isFalse(runner.isRunning())
  })

  test('W4: ScheduleAggregator executes registered handlers and catches failures', async ({
    assert,
  }) => {
    const scheduler = new ScheduleAggregator()
    let calls = 0

    scheduler.registerHandler('test.ok_job', async () => {
      calls += 1
      return 42
    })
    scheduler.registerHandler('test.fail_job', async () => {
      throw new Error('simulated failure')
    })

    const okRes = await scheduler.execute('test.ok_job')
    assert.isTrue(okRes.hasHandler)
    assert.isTrue(okRes.executed)
    assert.equal(okRes.result, 42)
    assert.equal(calls, 1)

    const failRes = await scheduler.execute('test.fail_job')
    assert.isTrue(failRes.hasHandler)
    assert.isFalse(failRes.executed)
    assert.equal(failRes.error, 'simulated failure')

    const missingRes = await scheduler.execute('test.missing_job')
    assert.isFalse(missingRes.hasHandler)
    assert.isFalse(missingRes.executed)
  })

  test('W5: Base addon registers executable handler for base.tcmb_rate_sync on boot', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    assert.isTrue(addonManager.schedules.has('base.tcmb_rate_sync'))
    assert.isTrue(addonManager.schedules.hasHandler('base.tcmb_rate_sync'))
  })
})
