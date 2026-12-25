/** Planlama kuralları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import { GetWarehouse as StockGetWarehouse } from '@atlas/addon-stock/contracts'
import type { PlanningRuleRefs } from '../../application/planning-rule.ts'

export const planningRuleRefs = (bus: () => QueryBus): PlanningRuleRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  warehouseId: (id) => bus().ask(StockGetWarehouse, { id }),
})
