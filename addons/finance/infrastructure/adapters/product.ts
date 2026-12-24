/** Ürün ve birim sözleşmeleri (opsiyonel bağımlılık; Mimari Kitapçık 4.4). */
import type { QueryBus } from '@atlas/sdk'
import { GetPurchasable, GetSellable, ListProductUnits, ListVariants } from '@atlas/addon-product/contracts'
import type { Products } from '../../application/ports/catalog.ts'

export function productCatalog(bus: () => QueryBus): Products {
  return {
    variants: async () => (await bus().ask(ListVariants, {})).map((v) => ({ id: v.id, code: v.code, name: v.name })),
    async sellable(variantId, date) {
      const s = await bus().ask(GetSellable, { variantId, date })
      return { uomCode: s.saleUomCode, taxIds: s.saleTaxIds, withholdingCode: s.withholdingCode }
    },
    async purchasable(variantId) {
      const p = await bus().ask(GetPurchasable, { variantId })
      return { uomCode: p.purchaseUomCode, taxIds: p.purchaseTaxIds }
    },
    units: async () => (await bus().ask(ListProductUnits, {})).map((u) => ({ code: u.code, name: u.name })),
  }
}
