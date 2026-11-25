import ProductTemplate from '../../product/models/product_template.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface LandedCostAllocationInput {
  productId: number
  quantity: number
}

export interface LandedCostItemResult {
  productId: number
  productName: string
  quantity: number
  oldCost: number
  allocatedCost: number
  addedCostPerUnit: number
  newCost: number
}

export interface LandedCostResult {
  totalAdditionalCost: number
  costType: 'freight' | 'customs' | 'insurance' | 'storage' | string
  splitMethod: 'by_quantity' | 'by_current_cost' | 'equal'
  allocations: LandedCostItemResult[]
}

export class LandedCostService {
  /**
   * 🚢 Odoo Standartlarında İthalat & Ek Maliyet Dağıtım Motoru (Landed Costs Engine)
   * Navlun, gümrük, sigorta gibi ek masrafları ürünlerin birim maliyetlerine (Unit Cost) dağıtır.
   */
  async applyLandedCost(data: {
    reference?: string
    additionalCost: number
    costType: 'freight' | 'customs' | 'insurance' | 'storage' | string
    splitMethod: 'by_quantity' | 'by_current_cost' | 'equal'
    items: LandedCostAllocationInput[]
  }): Promise<LandedCostResult> {
    const totalAddCost = roundMoney(data.additionalCost)
    if (totalAddCost <= 0) {
      throw new Error("Ek maliyet tutarı 0'dan büyük olmalıdır.")
    }

    if (!data.items || data.items.length === 0) {
      throw new Error('Maliyet dağıtımı yapılacak en az bir ürün seçilmelidir.')
    }

    const productIds = data.items.map((i) => i.productId)
    const products = await ProductTemplate.query().whereIn('id', productIds)
    const productMap = new Map(products.map((p) => [p.id, p]))

    const totalQty = data.items.reduce((sum, i) => sum + Math.max(1, Number(i.quantity) || 1), 0)
    const totalCurrentVal = data.items.reduce((sum, i) => {
      const p = productMap.get(i.productId)
      const cost = Number(p?.cost || p?.price || 0)
      return sum + cost * Math.max(1, Number(i.quantity) || 1)
    }, 0)

    const allocations: LandedCostItemResult[] = []

    for (const item of data.items) {
      const product = productMap.get(item.productId)
      if (!product) continue

      const qty = Math.max(1, Number(item.quantity) || 1)
      const oldCost = Number(product.cost || product.price || 0)
      let allocatedCost = 0

      if (data.splitMethod === 'by_quantity') {
        allocatedCost = roundMoney((totalAddCost * qty) / totalQty)
      } else if (data.splitMethod === 'by_current_cost') {
        const itemVal = oldCost * qty
        allocatedCost =
          totalCurrentVal > 0
            ? roundMoney((totalAddCost * itemVal) / totalCurrentVal)
            : roundMoney(totalAddCost / data.items.length)
      } else {
        // 'equal'
        allocatedCost = roundMoney(totalAddCost / data.items.length)
      }

      const addedCostPerUnit = roundMoney(allocatedCost / qty)
      const newCost = roundMoney(oldCost + addedCostPerUnit)

      product.cost = newCost
      await product.save()

      allocations.push({
        productId: product.id,
        productName: product.name,
        quantity: qty,
        oldCost,
        allocatedCost,
        addedCostPerUnit,
        newCost,
      })
    }

    await audit.log({
      module: 'stock',
      action: 'İthalat / Ek Maliyet Dağıtıldı (Landed Cost)',
      summary: `₺${totalAddCost.toLocaleString('tr-TR')} ek maliyet (${data.costType}) ${allocations.length} ürüne dağıtıldı.`,
      details: `Yöntem: ${data.splitMethod}, Referans: ${data.reference || 'LC-AUTO'}`,
      entityType: 'product_template',
    })

    return {
      totalAdditionalCost: totalAddCost,
      costType: data.costType,
      splitMethod: data.splitMethod,
      allocations,
    }
  }
}

const landedCostService = new LandedCostService()
export default landedCostService
