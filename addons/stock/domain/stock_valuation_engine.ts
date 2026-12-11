/**
 * StockValuationEngine — Pure Domain Engine for ABC Classification, Valuation & Dead-Stock Analytics
 * Follows SAP S/4HANA MM-IM & Microsoft Dynamics 365 SCM Inventory Analytics standards.
 */

export interface ValuationItemInput {
  productId: number
  productName: string
  sku: string
  categoryName: string
  onHandQty: number
  reservedQty: number
  unitCost: number
  salePrice: number
  lastMoveDaysAgo: number | null
}

export interface EvaluatedStockItem extends ValuationItemInput {
  availableQty: number
  totalCostValue: number
  potentialSalesValue: number
  valueSharePct: number
  cumulativeSharePct: number
  abcClass: 'A' | 'B' | 'C'
  isDeadStock: boolean
  isLowStock: boolean
}

export interface ValuationSummary {
  totalInventoryValue: number
  totalPotentialRevenue: number
  totalUnitsOnHand: number
  totalUnitsReserved: number
  classACount: number
  classAValue: number
  classBCount: number
  classBValue: number
  classCCount: number
  classCValue: number
  deadStockCount: number
  deadStockValue: number
  items: EvaluatedStockItem[]
}

export const SCRAP_REASON_LABELS: Record<string, string> = {
  damaged: 'Hasarlı / Kırık',
  expired: 'Son Kullanma Tarihi Geçmiş',
  quality_fail: 'Kalite Kontrol Reddi',
  production_waste: 'Üretim Firesi',
  obsolete: 'Kullanım Dışı / Eski Seri',
  other: 'Diğer',
}

export const VALUATION_METHOD_LABELS: Record<string, string> = {
  avco: 'Hareketli Ortalama Maliyet',
  fifo: 'İlk Giren İlk Çıkar',
  standard: 'Standart Maliyet',
}

export class StockValuationEngine {
  static evaluate(inputs: ValuationItemInput[], deadStockDays = 90): ValuationSummary {
    const baseItems = inputs.map((item) => {
      const onHand = Number(item.onHandQty || 0)
      const reserved = Number(item.reservedQty || 0)
      const availableQty = Math.max(0, onHand - reserved)
      const unitCost = Math.max(0, Number(item.unitCost || 0))
      const salePrice = Math.max(0, Number(item.salePrice || 0))
      const totalCostValue = Math.max(0, onHand) * unitCost
      const potentialSalesValue = Math.max(0, onHand) * salePrice
      return {
        ...item,
        onHandQty: onHand,
        reservedQty: reserved,
        availableQty,
        unitCost,
        salePrice,
        totalCostValue,
        potentialSalesValue,
      }
    })

    // Sort descending by inventory value for Pareto ABC calculation
    baseItems.sort((a, b) => b.totalCostValue - a.totalCostValue)

    const totalInventoryValue = baseItems.reduce((sum, i) => sum + i.totalCostValue, 0)
    const totalPotentialRevenue = baseItems.reduce((sum, i) => sum + i.potentialSalesValue, 0)
    const totalUnitsOnHand = baseItems.reduce((sum, i) => sum + Math.max(0, i.onHandQty), 0)
    const totalUnitsReserved = baseItems.reduce((sum, i) => sum + Math.max(0, i.reservedQty), 0)

    let cumulative = 0
    let classACount = 0
    let classAValue = 0
    let classBCount = 0
    let classBValue = 0
    let classCCount = 0
    let classCValue = 0
    let deadStockCount = 0
    let deadStockValue = 0

    const items: EvaluatedStockItem[] = baseItems.map((item) => {
      const valueSharePct =
        totalInventoryValue > 0 ? (item.totalCostValue / totalInventoryValue) * 100 : 0
      cumulative += valueSharePct

      let abcClass: 'A' | 'B' | 'C' = 'C'
      if (item.totalCostValue > 0) {
        if (cumulative <= 80 || classACount === 0) {
          abcClass = 'A'
          classACount++
          classAValue += item.totalCostValue
        } else if (cumulative <= 95) {
          abcClass = 'B'
          classBCount++
          classBValue += item.totalCostValue
        } else {
          abcClass = 'C'
          classCCount++
          classCValue += item.totalCostValue
        }
      } else {
        classCCount++
      }

      const isDeadStock =
        item.onHandQty > 0 && item.lastMoveDaysAgo !== null && item.lastMoveDaysAgo >= deadStockDays
      if (isDeadStock) {
        deadStockCount++
        deadStockValue += item.totalCostValue
      }

      return {
        ...item,
        valueSharePct: Number(valueSharePct.toFixed(1)),
        cumulativeSharePct: Number(Math.min(100, cumulative).toFixed(1)),
        abcClass,
        isDeadStock,
        isLowStock: item.onHandQty <= 5,
      }
    })

    return {
      totalInventoryValue,
      totalPotentialRevenue,
      totalUnitsOnHand,
      totalUnitsReserved,
      classACount,
      classAValue,
      classBCount,
      classBValue,
      classCCount,
      classCValue,
      deadStockCount,
      deadStockValue,
      items,
    }
  }
}
