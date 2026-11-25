import { test } from '@japa/runner'
import currencyService from '../../addons/base/services/currency_service.ts'
import Currency from '../../addons/base/models/currency.ts'
import StockLot from '../../addons/stock/models/stock_lot.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import { DateTime } from 'luxon'

test.group('Enterprise Multi-Currency & TCMB Engine', (group) => {
  group.setup(async () => {
    await currencyService.ensureSeed()
    await currencyService.setBaseCurrency('TRY')
  })

  test('ensureSeed seeds default currencies and sets base to TRY', async ({ assert }) => {
    await currencyService.ensureSeed()
    const base = await currencyService.getBaseCurrency()
    assert.equal(base.code, 'TRY')
    assert.equal(base.isBase, true)

    const currencies = await currencyService.getActiveCurrencies()
    assert.isAbove(currencies.length, 2)
  })

  test('convert performs accurate cross-currency math', async ({ assert }) => {
    await currencyService.ensureSeed()
    const usd = await Currency.query().where('code', 'USD').firstOrFail()
    const usdRate = Number(usd.rate)

    const res = await currencyService.convert(100, 'USD', 'TRY')
    assert.equal(res.convertedAmount, Math.round(100 * usdRate * 100) / 100)
    assert.equal(res.fromCode, 'USD')
    assert.equal(res.toCode, 'TRY')
  })

  test('fetchTcmbRates parses and syncs rates or gracefully fallbacks', async ({ assert }) => {
    const result = await currencyService.fetchTcmbRates()
    assert.isBoolean(result.success)
    assert.isString(result.date)
  })

  test('getRateAtDate returns accurate fallback rate and handles manual rates', async ({
    assert,
  }) => {
    await currencyService.ensureSeed()
    const usd = await Currency.query().where('code', 'USD').firstOrFail()

    // Add a manual rate for a specific historical date
    const testDate = '2026-08-01'
    await currencyService.addOrUpdateRate(usd.id, {
      rate: 45.5,
      date: testDate,
      source: 'manual',
    })

    const historicalRate = await currencyService.getRateAtDate('USD', '2026-08-05')
    assert.isNotNull(historicalRate)
    assert.equal(historicalRate!.rate, 45.5)
    assert.closeTo(historicalRate!.inverseRate, 1 / 45.5, 0.0001)

    // Base currency should always return 1.0
    const tryRate = await currencyService.getRateAtDate('TRY', '2026-08-05')
    assert.isNotNull(tryRate)
    assert.equal(tryRate!.rate, 1.0)
    assert.equal(tryRate!.inverseRate, 1.0)
  })

  test('compute converts correctly across foreign currencies using company base', async ({
    assert,
  }) => {
    await currencyService.ensureSeed()
    const usd = await Currency.query().where('code', 'USD').firstOrFail()
    const eur = await Currency.query().where('code', 'EUR').firstOrFail()

    // 100 USD to EUR
    const computedEur = await currencyService.compute(100, usd, eur)
    assert.isNumber(computedEur)
    assert.isAbove(computedEur, 0)

    // Convert back should yield approximately 100 USD
    const backToUsd = await currencyService.compute(computedEur, eur, usd)
    assert.closeTo(backToUsd, 100, 0.05)
  })
})

test.group('Stock Lots, SKT & Traceability', () => {
  test('StockLot computes SKT days until expiration and status correctly', async ({ assert }) => {
    let product = await ProductTemplate.query().first()
    if (!product) {
      product = await ProductTemplate.create({
        name: 'Test İlaç / Hammadde',
        price: 150,
        cost: 80,
        status: 'active',
        type: 'storable',
        trackingType: 'lot',
        useExpirationDate: true,
        shelfLifeDays: 365,
        canBeSold: true,
        canBePurchased: true,
      })
    }

    // 1. Expiring soon lot (10 days left)
    const expiringSoonLot = new StockLot()
    expiringSoonLot.name = 'LOT-TEST-SOON'
    expiringSoonLot.productId = product.id
    expiringSoonLot.expirationDate = DateTime.now().plus({ days: 10 })
    expiringSoonLot.onHand = 50

    assert.equal(expiringSoonLot.expirationStatus, 'expiring_soon')
    assert.isAtMost(expiringSoonLot.daysUntilExpiration!, 10)

    // 2. Expired lot (5 days ago)
    const expiredLot = new StockLot()
    expiredLot.name = 'LOT-TEST-EXPIRED'
    expiredLot.productId = product.id
    expiredLot.expirationDate = DateTime.now().minus({ days: 5 })
    expiredLot.onHand = 20

    assert.equal(expiredLot.expirationStatus, 'expired')
    assert.isBelow(expiredLot.daysUntilExpiration!, 0)

    // 3. Valid lot (120 days left)
    const validLot = new StockLot()
    validLot.name = 'LOT-TEST-VALID'
    validLot.productId = product.id
    validLot.expirationDate = DateTime.now().plus({ days: 120 })
    validLot.onHand = 100

    assert.equal(validLot.expirationStatus, 'valid')
    assert.isAbove(validLot.daysUntilExpiration!, 30)
  })
})
