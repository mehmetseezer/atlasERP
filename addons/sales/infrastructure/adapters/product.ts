/** Ürün, fiyat ve birim sözleşmeleri (Bölüm 4.4: yalnızca adapters/ içinden). */
import type { QueryBus } from '@atlas/sdk'
import {
  GetProduct,
  GetSellable,
  ListCategories,
  ListPricelists,
  ListProductUnits,
  ListVariants,
  ResolvePrice,
} from '@atlas/addon-product/contracts'
import type { Products } from '../../application/ports/catalog.ts'

export function productCatalog(bus: () => QueryBus): Products {
  return {
    variants: async () => (await bus().ask(ListVariants, {})).map((v) => ({ id: v.id, code: v.code, name: v.name })),
    async sellable(variantId, date) {
      const s = await bus().ask(GetSellable, { variantId, date })
      return {
        sellable: s.sellable,
        reason: s.reason,
        saleUomCode: s.saleUomCode,
        saleTaxIds: s.saleTaxIds,
        withholdingCode: s.withholdingCode,
      }
    },
    async price(input) {
      const p = await bus().ask(ResolvePrice, {
        variantId: input.variantId,
        qty: input.qty,
        uom: input.uom,
        date: input.date,
        currency: input.currency,
        ...(input.pricelistId ? { pricelistId: input.pricelistId } : {}),
      })
      return {
        found: p.found,
        price: p.price,
        currencyCode: p.currencyCode,
        includesTax: p.includesTax,
        pricelistId: p.pricelistId,
      }
    },
    pricelists: async () =>
      (await bus().ask(ListPricelists, {}))
        .filter((p) => p.isActive)
        .map((p) => ({ id: p.id, code: p.code, name: p.name, currencyCode: p.currencyCode })),
    async categoryIds(variantId) {
      const { categoryId } = await bus().ask(GetProduct, { variantId })
      if (!categoryId) return []
      const parents = new Map((await bus().ask(ListCategories, {})).map((c) => [c.id, c.parentId]))
      const ids: string[] = []
      for (let id: string | null = categoryId; id && !ids.includes(id); id = parents.get(id) ?? null) ids.push(id)
      return ids
    },
    units: async () => (await bus().ask(ListProductUnits, {})).map((u) => ({ code: u.code, name: u.name })),
  }
}
