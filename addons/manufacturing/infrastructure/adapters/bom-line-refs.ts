/** Ürün reçetesi satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { BomLineRefs } from '../../application/bom-line.ts'

export const bomLineRefs = (bus: () => QueryBus): BomLineRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
})
