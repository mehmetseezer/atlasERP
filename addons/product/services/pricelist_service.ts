import ProductPricelist from '../models/product_pricelist.ts'
import PricelistItem from '../models/pricelist_item.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface PricelistPriceResult {
  unitPrice: number
  discount: number
  percentDiscount: number
  originalPrice: number
  appliedRuleId: number | null
}

export class PricelistService {
  /**
   * 🏷️ Odoo Standartlarında Çoklu Fiyat Listesi & Kademeli Miktar İskontosu Hesaplama Motoru
   * Öncelik Sıralaması (Specificity Matrix):
   * 1. Ürüne Özel Kural (Product-specific) + Yüksek Miktar Eşiği
   * 2. Kategoriye Özel Kural (Category-specific) + Yüksek Miktar Eşiği
   * 3. Genel Tüm Ürünler Kuralı (Global) + Yüksek Miktar Eşiği
   */
  async calculateUnitPrice(
    pricelistId: number | null,
    productId: number,
    quantity: number,
    basePrice: number,
    categoryId?: number | null
  ): Promise<PricelistPriceResult> {
    const rawBasePrice = roundMoney(basePrice)
    const qty = Math.max(1, quantity)

    if (!pricelistId || pricelistId <= 0) {
      return {
        unitPrice: rawBasePrice,
        discount: 0,
        percentDiscount: 0,
        originalPrice: rawBasePrice,
        appliedRuleId: null,
      }
    }

    const pricelist = await ProductPricelist.query()
      .where('id', pricelistId)
      .where('isActive', true)
      .first()

    if (!pricelist) {
      return {
        unitPrice: rawBasePrice,
        discount: 0,
        percentDiscount: 0,
        originalPrice: rawBasePrice,
        appliedRuleId: null,
      }
    }

    // Kuralları çek
    const rules = await PricelistItem.query()
      .where('pricelistId', pricelist.id)
      .where('minQuantity', '<=', qty)
      .andWhere((builder) => {
        builder.where('productId', productId)
        if (categoryId) {
          builder.orWhere('categoryId', categoryId)
        }
        builder.orWhere((sub) => {
          sub.whereNull('productId').whereNull('categoryId')
        })
      })

    if (rules.length === 0) {
      return {
        unitPrice: rawBasePrice,
        discount: 0,
        percentDiscount: 0,
        originalPrice: rawBasePrice,
        appliedRuleId: null,
      }
    }

    // Specificity score hesaplama:
    // Product match: 100 puan, Category match: 50 puan, Global: 10 puan + minQuantity
    rules.sort((a, b) => {
      const scoreA =
        (a.productId === productId ? 100 : a.categoryId ? 50 : 10) + Number(a.minQuantity)
      const scoreB =
        (b.productId === productId ? 100 : b.categoryId ? 50 : 10) + Number(b.minQuantity)
      return scoreB - scoreA
    })

    const appliedRule = rules[0]
    let computedPrice = rawBasePrice
    let discount = 0
    let percentDiscount = 0

    if (appliedRule.computePrice === 'fixed') {
      computedPrice = roundMoney(Number(appliedRule.fixedPrice) || 0)
      discount = Math.max(0, roundMoney(rawBasePrice - computedPrice))
      percentDiscount = rawBasePrice > 0 ? roundMoney((discount / rawBasePrice) * 100) : 0
    } else if (appliedRule.computePrice === 'percentage') {
      percentDiscount = Number(appliedRule.percentDiscount) || 0
      discount = roundMoney((rawBasePrice * percentDiscount) / 100)
      computedPrice = Math.max(0, roundMoney(rawBasePrice - discount))
    }

    return {
      unitPrice: computedPrice,
      discount,
      percentDiscount,
      originalPrice: rawBasePrice,
      appliedRuleId: appliedRule.id,
    }
  }
}

const pricelistService = new PricelistService()
export default pricelistService
