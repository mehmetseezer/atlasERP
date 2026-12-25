/** Ürün reçeteleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { BomRefs } from '../../application/bom.ts'
import type { ManufacturingTables } from '../../application/tables.ts'

export const bomRefs = (t: Pick<ManufacturingTables, 'routings'>, bus: () => QueryBus): BomRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  routingId: (id) => t.routings.findOne({ id }),
})
