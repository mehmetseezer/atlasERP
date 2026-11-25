import ProductTemplate from '../../product/models/product_template.ts'
import PricelistItem from '../../product/models/pricelist_item.ts'
import Uom from '../../product/models/uom.ts'
import AccountTax from '../../base/models/tax.ts'
import { currencyService } from '../../base/services/currency_service.ts'

export interface PricingResolutionInput {
  productId: number
  quantity: number
  uomId?: number | null
  partnerId?: number | null
  pricelistId?: number | null
  currencyId?: number | null
  companyId: number
  taxId?: number | null
  discountValue?: number
  client?: any
}

export interface PricingResolutionResult {
  productId: number
  productCode: string
  productName: string
  quantity: number
  uomId: number | null
  uomName: string
  unitPrice: number
  discountType: 'percentage'
  discountValue: number
  taxId: number | null
  taxName: string | null
  taxRate: number
  priceSubtotal: number
  priceTax: number
  priceTotal: number
}

export class SalesPricingService {
  /**
   * Deterministik Fiyatlandırma Pipeline'ı
   */
  async resolve(input: PricingResolutionInput): Promise<PricingResolutionResult> {
    const client = input.client
    const product = await (client ? ProductTemplate.query({ client }) : ProductTemplate.query())
      .where('id', input.productId)
      .firstOrFail()
    const productCode = product.internalRef || product.barcode || `PROD-${product.id}`
    const productName = product.name
    const qty = Math.max(0.0001, Number(input.quantity) || 1)

    // 1. Resolve UoM
    let uomId = input.uomId || null
    let uomName = 'Birim'
    let uomFactor = 1

    if (uomId) {
      const uom = await (client ? Uom.query({ client }) : Uom.query()).where('id', uomId).first()
      if (uom) {
        uomName = uom.name
        uomFactor = Number(uom.factor) || 1
      }
    }

    // 2. Base Product Price
    let unitPrice = Number(product.price) || 0

    // Apply UoM scaling if specified
    if (uomFactor !== 1 && uomFactor > 0) {
      unitPrice = unitPrice * uomFactor
    }

    // 3. Resolve Pricelist Rules (if any)
    let discountValue = Math.min(100, Math.max(0, Number(input.discountValue) || 0))

    if (input.pricelistId) {
      const items = await (client ? PricelistItem.query({ client }) : PricelistItem.query())
        .where('pricelist_id', input.pricelistId)
        .where((q) => {
          q.where('product_id', product.id).orWhereNull('product_id')
        })
        .where('min_quantity', '<=', qty)
        .orderBy('min_quantity', 'desc')

      if (items.length > 0) {
        const matchedItem = items[0]
        if (matchedItem.computePrice === 'fixed' && matchedItem.fixedPrice !== null) {
          unitPrice = Number(matchedItem.fixedPrice)
        } else if (
          matchedItem.computePrice === 'percentage' &&
          matchedItem.percentDiscount !== null &&
          matchedItem.percentDiscount !== undefined
        ) {
          discountValue = Math.max(discountValue, Number(matchedItem.percentDiscount))
        }
      }
    }

    // 4. Resolve Currency
    if (input.currencyId) {
      const targetCurrency = await currencyService.getRateAtDate(
        input.currencyId,
        undefined,
        client
      )
      if (
        targetCurrency &&
        targetCurrency.rate &&
        targetCurrency.rate > 0 &&
        targetCurrency.source !== 'BASE'
      ) {
        // If order currency is foreign, convert unitPrice to target currency
        // (Assuming base price is in base currency TRY)
        unitPrice = unitPrice / Number(targetCurrency.rate)
      }
    }

    unitPrice = Math.round(unitPrice * 10000) / 10000

    // 5. Calculate Subtotal with Percentage Discount
    const rawSubtotal = qty * unitPrice * (1 - discountValue / 100)
    const priceSubtotal = Math.round(rawSubtotal * 100) / 100

    // 6. Calculate Tax
    let taxId: number | null = input.taxId || null
    let taxName: string | null = null
    let taxRate = 0

    if (taxId) {
      const tax = await (client ? AccountTax.query({ client }) : AccountTax.query())
        .where('id', taxId)
        .first()
      if (tax && tax.isActive) {
        taxName = tax.name
        taxRate = Number(tax.rate) || 0
      }
    } else {
      // Default tax: 20% KDV if exists or 0%
      const defaultTax = await (client ? AccountTax.query({ client }) : AccountTax.query())
        .where((q) => q.where('company_id', input.companyId).orWhereNull('company_id'))
        .where('is_active', true)
        .where('rate', 20.0)
        .first()

      if (defaultTax) {
        taxId = defaultTax.id
        taxName = defaultTax.name
        taxRate = Number(defaultTax.rate)
      }
    }

    const priceTax = Math.round(priceSubtotal * (taxRate / 100) * 100) / 100
    const priceTotal = Math.round((priceSubtotal + priceTax) * 100) / 100

    return {
      productId: product.id,
      productCode,
      productName,
      quantity: qty,
      uomId,
      uomName,
      unitPrice,
      discountType: 'percentage',
      discountValue,
      taxId,
      taxName,
      taxRate,
      priceSubtotal,
      priceTax,
      priceTotal,
    }
  }
}

export const salesPricingService = new SalesPricingService()
