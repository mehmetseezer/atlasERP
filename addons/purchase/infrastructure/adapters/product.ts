/** Ürün ve birim sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError, ValidationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ConvertProductQuantity, GetPurchasable, ListProductUnits, ListVariants } from '@atlas/addon-product/contracts'
import type { Products } from '../../application/ports/catalog.ts'

export function productCatalog(bus: () => QueryBus): Products {
  return {
    variants: async () => (await bus().ask(ListVariants, {})).map((v) => ({ id: v.id, code: v.code, name: v.name })),
    async purchasable(variantId) {
      const p = await bus().ask(GetPurchasable, { variantId })
      return {
        purchasable: p.purchasable,
        reason: p.reason,
        purchaseUomCode: p.purchaseUomCode,
        purchaseTaxIds: p.purchaseTaxIds,
      }
    },
    async convert(variantId, quantity, from, to) {
      try {
        return (await bus().ask(ConvertProductQuantity, { variantId, quantity, from, to })).quantity
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ValidationError) return undefined
        throw error
      }
    },
    units: async () => (await bus().ask(ListProductUnits, {})).map((u) => ({ code: u.code, name: u.name })),
  }
}
