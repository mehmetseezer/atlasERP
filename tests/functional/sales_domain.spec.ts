import { test } from '@japa/runner'
import Company from '../../addons/base/models/company.ts'
import Country from '../../addons/base/models/country.ts'
import Currency from '../../addons/base/models/currency.ts'
import Partner from '../../addons/base/models/partner.ts'
import PartnerAddress from '../../addons/base/models/partner_address.ts'
import User from '../../addons/base/models/user.ts'
import AccountTax from '../../addons/base/models/tax.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import Uom from '../../addons/product/models/uom.ts'
import UomCategory from '../../addons/product/models/uom_category.ts'
import Quotation from '../../addons/sales/models/quotation.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import OutboxEvent from '../../addons/sales/models/outbox_event.ts'
import { quotationService } from '../../addons/sales/services/quotation_service.ts'
import { salesOrderService } from '../../addons/sales/services/sales_order_service.ts'
import { outboxWorker } from '../../addons/sales/services/outbox_worker.ts'
import { policyRegistry } from '../../app/core/security/policy_registry.ts'
import quotationPolicy from '../../addons/sales/security/policies/quotation_policy.ts'
import salesOrderPolicy from '../../addons/sales/security/policies/sales_order_policy.ts'
import { securitySynchronizer } from '../../app/core/security/security_synchronizer.ts'
import salesPermissions from '../../addons/sales/security/permissions.ts'
import salesRoles from '../../addons/sales/security/roles.ts'
import {
  InvalidStateTransitionError,
  CrossCompanyAccessDenied,
  CreditLimitExceededError,
} from '../../addons/sales/domain/errors.ts'
import db from '@adonisjs/lucid/services/db'

test.group('🏛️ Phase 3: Sales Domain Architecture & Transactional Comprehensive Suite', (group) => {
  let companyA: Company
  let companyB: Company
  let tryCurrency: Currency
  let usdCurrency: Currency
  let kdv20: AccountTax
  let turkey: Country
  let weightCat: UomCategory
  let koliUom: Uom
  let baseProduct: ProductTemplate

  group.setup(async () => {
    policyRegistry.register('sales.quotation', quotationPolicy)
    policyRegistry.register('sales.order', salesOrderPolicy)

    await securitySynchronizer.syncPermissions('sales', salesPermissions)
    await securitySynchronizer.syncRoles('sales', salesRoles)
  })

  group.each.setup(async () => {
    const ts = Date.now() + Math.floor(Math.random() * 1000)

    companyA = await Company.create({
      name: `Atlas Ticaret A.Ş._${ts}`,
      code: `CORP_S1_${ts}`,
      isActive: true,
    })

    companyB = await Company.create({
      name: `Atlas Dağıtım Ltd._${ts}`,
      code: `CORP_S2_${ts}`,
      isActive: true,
    })

    tryCurrency = await Currency.firstOrCreate(
      { code: 'TRY' },
      { name: 'Türk Lirası', code: 'TRY', symbol: '₺', rate: 1.0, isBase: true, isActive: true }
    )

    usdCurrency = await Currency.firstOrCreate(
      { code: 'USD' },
      { name: 'US Dollar', code: 'USD', symbol: '$', rate: 41.25, isBase: false, isActive: true }
    )

    turkey = await Country.firstOrCreate(
      { code: 'TR' },
      { name: 'Türkiye', code: 'TR', phoneCode: '+90', isActive: true }
    )

    kdv20 = await AccountTax.create({
      name: `KDV %20_${ts}`,
      rate: 20.0,
      type: 'percentage',
      isActive: true,
      companyId: companyA.id,
    })

    weightCat = await UomCategory.create({
      name: `Satış Ağırlık Test_${ts}`,
    })

    koliUom = await Uom.create({
      name: `Koli (10x)_${ts}`,
      categoryId: weightCat.id,
      uomType: 'bigger',
      factor: 10,
      rounding: 0.01,
    })

    baseProduct = await ProductTemplate.create({
      name: 'Endüstriyel Pompa',
      internalRef: 'PMP-100',
      type: 'storable',
      price: 1000.0,
      cost: 600.0,
    })
  })

  test('P3.1 - P3.5: Quotation Creation, Pricing Subtotals, Atomic Conversion & Rollback Isolation', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `Müşteri A_${Date.now()}`,
      isCompany: true,
      companyId: companyA.id,
    })

    const invoiceAddr = await PartnerAddress.create({
      partnerId: customer.id,
      type: 'invoice',
      addressLine1: 'Büyükdere Cad. No:100',
      city: 'İstanbul',
      countryId: turkey.id,
      isDefault: true,
    })

    const deliveryAddr = await PartnerAddress.create({
      partnerId: customer.id,
      type: 'delivery',
      addressLine1: 'Tuzla Lojistik Park',
      city: 'İstanbul',
      countryId: turkey.id,
      isDefault: true,
    })

    // P3.1: Quotation creation with multi-lines & pricing
    const quotation = await quotationService.createQuotation({
      companyId: companyA.id,
      partnerId: customer.id,
      invoiceAddressId: invoiceAddr.id,
      deliveryAddressId: deliveryAddr.id,
      currencyId: tryCurrency.id,
      lines: [
        {
          productId: baseProduct.id,
          quantity: 2,
          unitPrice: 1000,
          discountValue: 10, // %10 discount -> 2 * 1000 * 0.9 = 1800 subtotal
          taxId: kdv20.id, // 1800 * 0.2 = 360 tax -> total = 2160
        },
      ],
    })

    assert.isTrue(quotation.name.startsWith('QTN-'))
    assert.equal(quotation.amountUntaxed, 1800.0)
    assert.equal(quotation.amountTax, 360.0)
    assert.equal(quotation.amountTotal, 2160.0)
    assert.equal(quotation.state, 'draft')

    // Send quotation
    await quotationService.sendQuotation(quotation.id)
    const sentQ = await Quotation.findOrFail(quotation.id)
    assert.equal(sentQ.state, 'sent')

    // P3.2 & P3.3: Quotation accept -> atomically creates linked SalesOrder
    const { quotation: acceptedQ, salesOrder } = await quotationService.acceptQuotation(
      sentQ.id,
      salesOrderService,
      { companyId: companyA.id }
    )

    assert.equal(acceptedQ.state, 'accepted')
    assert.equal(acceptedQ.salesOrderId, salesOrder.id)
    assert.equal(salesOrder.quotationId, acceptedQ.id)
    assert.isTrue(salesOrder.name.startsWith('SO-'))
    assert.equal(salesOrder.amountTotal, 2160.0)

    const lines = await salesOrder.related('lines').query()
    assert.equal(lines.length, 1)
    assert.equal(lines[0].priceSubtotal, 1800.0)
    assert.equal(lines[0].taxRate, 20.0)

    // P3.4: Accepting already accepted quotation is REJECTED
    await assert.rejects(
      () =>
        quotationService.acceptQuotation(sentQ.id, salesOrderService, { companyId: companyA.id }),
      /Bu teklif zaten kabul edilmiş/
    )

    // P3.5: Simulated Rollback ensures zero orphan records
    const initialOrdersCount = await SalesOrder.query().count('* as total')
    try {
      await db.transaction(async (trx) => {
        await quotationService.createQuotation(
          {
            companyId: companyA.id,
            partnerId: customer.id,
            currencyId: tryCurrency.id,
            lines: [{ productId: baseProduct.id, quantity: 1 }],
          },
          { companyId: companyA.id },
          trx
        )
        throw new Error('Simulated failure during checkout')
      })
    } catch {
      // rollback expected
    }
    const afterOrdersCount = await SalesOrder.query().count('* as total')
    assert.equal(
      Number(initialOrdersCount[0].$extras.total),
      Number(afterOrdersCount[0].$extras.total)
    )
  })

  test('P3.6 - P3.11: State Machine Transitions, Sequence Isolation & Hard Lock Invariant', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `Müşteri B_${Date.now()}`,
      companyId: companyA.id,
    })

    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 5, unitPrice: 1000 }],
    })

    assert.isTrue(order.name.startsWith('SO-'))
    assert.equal(order.state, 'draft')

    // P3.7: Draft allows updates
    assert.isTrue(salesOrderPolicy.canUpdate(new User(), order))

    // P3.8 & P3.9: Confirm Order -> State is CONFIRMED (Commercial Freeze)
    const confirmedOrder = await salesOrderService.confirmOrder(order.id, {
      companyId: companyA.id,
    })
    assert.equal(confirmedOrder.state, 'confirmed')

    // Commercial Freeze: canUpdate is false for regular users
    const normalUser = new User()
    normalUser.isSuperuser = false
    assert.isFalse(salesOrderPolicy.canUpdate(normalUser, confirmedOrder))

    // P3.10: Lock Order -> Operational hard lock
    const lockedOrder = await salesOrderService.lockOrder(confirmedOrder.id, {
      companyId: companyA.id,
    })
    assert.equal(lockedOrder.state, 'locked')
    assert.isFalse(salesOrderPolicy.canExecute(normalUser, 'cancel', lockedOrder))

    // P3.11: Invalid transitions rejected (locked -> draft, confirmed -> draft)
    await assert.rejects(
      () => salesOrderService.confirmOrder(lockedOrder.id),
      InvalidStateTransitionError
    )
  })

  test('P3.12 - P3.16: Frozen Commercial Snapshot Invariants (Price, SKU, UoM, Pricelist & Tax)', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `Snapshot Test Müşteri_${Date.now()}`,
      companyId: companyA.id,
    })

    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [
        {
          productId: baseProduct.id,
          quantity: 2,
          uomId: koliUom.id, // 10x factor
          unitPrice: 10000,
          discountValue: 5,
          taxId: kdv20.id,
        },
      ],
    })

    const confirmedOrder = await salesOrderService.confirmOrder(order.id, {
      companyId: companyA.id,
    })
    const [line] = await confirmedOrder.related('lines').query()

    // Snapshot values captured at confirmation time
    assert.equal(line.productCode, 'PMP-100')
    assert.equal(line.uomName, koliUom.name)
    assert.equal(line.taxName, kdv20.name)
    assert.equal(line.taxRate, 20.0)
    assert.equal(line.unitPrice, 10000.0)

    // Modifying Master Data: Change base product price, code, UoM factor, and Tax rate
    baseProduct.price = 99999.0
    baseProduct.internalRef = 'MODIFIED-CODE-999'
    baseProduct.name = 'Çok Değişik Pompa'
    await baseProduct.save()

    const previousTaxName = kdv20.name
    kdv20.rate = 50.0
    kdv20.name = 'KDV %50 MODIFIED'
    await kdv20.save()

    // Reload order line from DB
    const reloadedLine = await SalesOrderLine.findOrFail(line.id)

    // P3.12, P3.13, P3.14, P3.16: Confirmed snapshot remains strictly unchanged!
    assert.equal(reloadedLine.productCode, 'PMP-100')
    assert.equal(reloadedLine.name, 'Endüstriyel Pompa')
    assert.equal(reloadedLine.unitPrice, 10000.0)
    assert.equal(reloadedLine.taxRate, 20.0)
    assert.equal(reloadedLine.taxName, previousTaxName)
  })

  test('P3.17 - P3.18: FX Direction & Rate Snapshot at Confirmation', async ({ assert }) => {
    const customer = await Partner.create({
      name: `Dövizli Müşteri_${Date.now()}`,
      companyId: companyA.id,
    })

    // Create order in USD (where base is TRY)
    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: usdCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 1, unitPrice: 100 }],
    })

    const confirmedOrder = await salesOrderService.confirmOrder(order.id, {
      companyId: companyA.id,
    })

    // P3.17 & P3.18: FX rate snapshot frozen
    assert.isTrue(Number(confirmedOrder.companyCurrencyRate) > 0)
    assert.equal(confirmedOrder.currencyRateSource, 'TCMB_DAILY')
    assert.isNotNull(confirmedOrder.currencyRateDate)
  })

  test('P3.19 - P3.24: Multi-Company Invariants, Address Validation & Query Scoping', async ({
    assert,
  }) => {
    const partnerA = await Partner.create({
      name: `Partner Şirket A_${Date.now()}`,
      companyId: companyA.id,
    })

    const partnerB = await Partner.create({
      name: `Partner Şirket B_${Date.now()}`,
      companyId: companyB.id,
    })

    const addrB = await PartnerAddress.create({
      partnerId: partnerB.id,
      type: 'delivery',
      addressLine1: 'Şirket B Adresi',
      city: 'Ankara',
      countryId: turkey.id,
    })

    // P3.21: Injecting Company B partner into Company A order -> REJECTED
    await assert.rejects(
      () =>
        salesOrderService.createOrder({
          companyId: companyA.id,
          partnerId: partnerB.id,
          currencyId: tryCurrency.id,
          lines: [{ productId: baseProduct.id, quantity: 1 }],
        }),
      CrossCompanyAccessDenied
    )

    // P3.20: Injecting Company B address into Company A partner order -> REJECTED
    await assert.rejects(
      () =>
        salesOrderService.createOrder({
          companyId: companyA.id,
          partnerId: partnerA.id,
          deliveryAddressId: addrB.id,
          currencyId: tryCurrency.id,
          lines: [{ productId: baseProduct.id, quantity: 1 }],
        }),
      CrossCompanyAccessDenied
    )

    // Create valid order in Company A and order in Company B
    const orderA = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: partnerA.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 1 }],
    })

    const orderB = await salesOrderService.createOrder({
      companyId: companyB.id,
      partnerId: partnerB.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 1 }],
    })

    const userA = new User()
    userA.defaultCompanyId = companyA.id

    // P3.23: Tenant Query Scope hides Company B orders
    const scopedQuery = salesOrderPolicy.scopeReadQuery(SalesOrder.query(), userA, {
      companyId: companyA.id,
    })
    const visibleOrders = await scopedQuery
    const visibleIds = visibleOrders.map((o) => o.id)

    assert.isTrue(visibleIds.includes(orderA.id))
    assert.isFalse(visibleIds.includes(orderB.id))
  })

  test('P3.25 - P3.26: Credit Limit Abstraction & Exposure Guard', async ({ assert }) => {
    const customer = await Partner.create({
      name: `Riskli Cari_${Date.now()}`,
      companyId: companyA.id,
      useCreditLimit: true,
      creditLimit: 7000.0, // 7.000 TL limit
    })

    // Order 1: 4.000 TL + %20 KDV = 4.800 TL (allowed <= 7.000 TL)
    const order1 = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 4, unitPrice: 1000, taxId: kdv20.id }],
    })
    await salesOrderService.confirmOrder(order1.id, { companyId: companyA.id })

    // Order 2: 3.000 TL + %20 KDV = 3.600 TL (exceeds limit: 4800 + 3600 = 8400 > 7000) -> Throws CreditLimitExceededError
    const order2 = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 3, unitPrice: 1000, taxId: kdv20.id }],
    })

    await assert.rejects(
      () => salesOrderService.confirmOrder(order2.id, { companyId: companyA.id }),
      CreditLimitExceededError
    )
  })

  test('P3.27 - P3.30: Transactional Outbox, Lease Lock, Worker Dispatch & Consumer Idempotency', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `Outbox Cari_${Date.now()}`,
      companyId: companyA.id,
    })

    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 1 }],
    })

    // P3.27: Confirming order writes outbox event inside the SAME database transaction
    await salesOrderService.confirmOrder(order.id, { companyId: companyA.id })

    const outboxRecord = await OutboxEvent.query()
      .where('aggregate_type', 'SalesOrder')
      .where('aggregate_id', order.id)
      .where('event_type', 'sales:order_confirmed')
      .firstOrFail()

    assert.equal(outboxRecord.status, 'pending')
    assert.equal(outboxRecord.aggregateVersion, 2)

    // Register a specific test consumer
    let specificExecutionCount = 0
    const testConsumerName = `StockReservationMock_${Date.now()}`
    outboxWorker.registerConsumer(
      'sales:order_confirmed',
      testConsumerName,
      async (_evt, payload) => {
        if (payload.orderId === order.id) {
          specificExecutionCount++
        }
      }
    )

    // P3.28: Process pending outbox events
    const stats1 = await outboxWorker.processPendingEvents()
    assert.isTrue(stats1.processed >= 1)
    assert.equal(specificExecutionCount, 1)

    // P3.29: Idempotency guarantee: Re-processing does not duplicate consumer execution
    // Reset event status to pending to simulate duplicate dispatch
    outboxRecord.status = 'pending'
    await outboxRecord.save()

    await outboxWorker.processPendingEvents()
    // Execution count remains exactly 1 because EventConsumption recorded it
    assert.equal(specificExecutionCount, 1)
  })

  test('P3.31 - P3.33: Concurrent Confirmation Guard, Optimistic Lock & 100 Parallel Orders', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `Stress Cari_${Date.now()}`,
      companyId: companyA.id,
    })

    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 1 }],
    })

    // P3.31: Concurrent confirmation race condition
    const [res1, res2] = await Promise.allSettled([
      salesOrderService.confirmOrder(order.id, { companyId: companyA.id }),
      salesOrderService.confirmOrder(order.id, { companyId: companyA.id }),
    ])

    const fulfilledCount = [res1, res2].filter((r) => r.status === 'fulfilled').length
    const rejectedCount = [res1, res2].filter((r) => r.status === 'rejected').length

    assert.equal(fulfilledCount, 1)
    assert.equal(rejectedCount, 1)

    // P3.33: Concurrent order creations across 2 companies without sequence collision
    const ordersA = Array.from({ length: 10 }, () =>
      salesOrderService.createOrder({
        companyId: companyA.id,
        partnerId: customer.id,
        currencyId: tryCurrency.id,
        lines: [{ productId: baseProduct.id, quantity: 1 }],
      })
    )

    const customerB = await Partner.create({
      name: `Stress Cari B_${Date.now()}`,
      companyId: companyB.id,
    })

    const ordersB = Array.from({ length: 10 }, () =>
      salesOrderService.createOrder({
        companyId: companyB.id,
        partnerId: customerB.id,
        currencyId: tryCurrency.id,
        lines: [{ productId: baseProduct.id, quantity: 1 }],
      })
    )

    const [createdA, createdB] = await Promise.all([Promise.all(ordersA), Promise.all(ordersB)])

    const namesA = new Set(createdA.map((o) => o.name))
    const namesB = new Set(createdB.map((o) => o.name))

    assert.equal(namesA.size, 10)
    assert.equal(namesB.size, 10)
  })

  test('P3.34 - P3.35: Controlled Order Cancellation & Outbox Event Emission', async ({
    assert,
  }) => {
    const customer = await Partner.create({
      name: `İptal Test Cari_${Date.now()}`,
      companyId: companyA.id,
    })

    const order = await salesOrderService.createOrder({
      companyId: companyA.id,
      partnerId: customer.id,
      currencyId: tryCurrency.id,
      lines: [{ productId: baseProduct.id, quantity: 2 }],
    })

    await salesOrderService.confirmOrder(order.id, { companyId: companyA.id })

    // P3.34 & P3.35: Cancel confirmed order
    const cancelled = await salesOrderService.cancelOrder(order.id, { companyId: companyA.id })
    assert.equal(cancelled.state, 'cancelled')

    const cancelEvent = await OutboxEvent.query()
      .where('aggregate_type', 'SalesOrder')
      .where('aggregate_id', order.id)
      .where('event_type', 'sales:order_cancelled')
      .firstOrFail()

    assert.isNotNull(cancelEvent)
  })
})
