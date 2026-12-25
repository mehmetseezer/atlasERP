/** İş emirleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import { GetWarehouse as StockGetWarehouse } from '@atlas/addon-stock/contracts'
import type { WorkOrderRefs } from '../../application/work-order.ts'
import type { ManufacturingTables } from '../../application/tables.ts'

export const workOrderRefs = (t: Pick<ManufacturingTables, 'boms' | 'routings'>, bus: () => QueryBus): WorkOrderRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  bomId: (id) => t.boms.findOne({ id }),
  routingId: (id) => t.routings.findOne({ id }),
  warehouseId: (id) => bus().ask(StockGetWarehouse, { id }),
})
