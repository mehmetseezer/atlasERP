/** product sözleşmeleri (isteğe bağlı bağımlılık; Mimari Kitapçık 4.4): gelen belge satırının ürünle eşleşmesi. */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetProductByBarcode, ListVariants } from '@atlas/addon-product/contracts'
import type { Catalog } from '../../application/ports/targets.ts'

export function productCatalog(bus: () => QueryBus, installed: () => boolean): Catalog {
  return {
    products: async () =>
      installed() ? (await bus().ask(ListVariants, {})).map((v) => ({ id: v.id, code: v.code, name: v.name })) : [],
    async byBarcode(barcode) {
      if (!installed()) return undefined
      try {
        return (await bus().ask(GetProductByBarcode, { barcode })).product.variantId
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
  }
}
