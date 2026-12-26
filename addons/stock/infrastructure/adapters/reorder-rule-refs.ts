/** Yeniden sipariş kuralları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { ReorderRuleRefs } from '../../application/reorder-rule.ts'
import type { StockTables } from '../../application/rows.ts'

export const reorderRuleRefs = (t: Pick<StockTables, 'warehouses'>, bus: () => QueryBus): ReorderRuleRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  warehouseId: (id) => t.warehouses.findOne({ id }),
})
