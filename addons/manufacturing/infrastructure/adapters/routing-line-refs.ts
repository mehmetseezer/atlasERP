/** Rota satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { RoutingLineRefs } from '../../application/routing-line.ts'
import type { ManufacturingTables } from '../../application/tables.ts'

export const routingLineRefs = (t: Pick<ManufacturingTables, 'workcenters'>, bus: () => QueryBus): RoutingLineRefs => ({
  workcenterId: (id) => t.workcenters.findOne({ id }),
  serviceVariantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
})
