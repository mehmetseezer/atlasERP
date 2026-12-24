/** Fırsat satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { OpportunityLineRefs } from '../../application/opportunity-line.ts'

export const opportunityLineRefs = (bus: () => QueryBus): OpportunityLineRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
})
