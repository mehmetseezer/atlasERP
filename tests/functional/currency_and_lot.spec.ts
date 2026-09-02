import { test } from '@japa/runner'
import currencyService from '../../addons/base/services/currency_service.ts'
import Currency from '../../addons/base/models/currency.ts'
import StockLot from '../../addons/stock/models/stock_lot.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import { DateTime } from 'luxon'

test.group('Enterprise Multi-Currency & TCMB Engine', (group) => {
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
    const tryRate = 1.0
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
})

test.group('Stock Lots, SKT & Traceability', (group) => {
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
