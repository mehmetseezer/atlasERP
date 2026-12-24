/** Ürün türü ve kategorisi (opsiyonel bağımlılık; Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetProduct, ListCategories } from '@atlas/addon-product/contracts'
import type { Products } from '../../application/ports/catalog.ts'

export function productCategories(bus: () => QueryBus, installed: () => boolean): Products {
  return {
    async find(variantId) {
      if (!installed()) return undefined
      try {
        const p = await bus().ask(GetProduct, { variantId })
        return { categoryId: p.categoryId, isService: p.type === 'service' }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    categories: async () =>
      installed()
        ? (await bus().ask(ListCategories, {})).map((c) => ({ id: c.id, name: c.path, parentId: c.parentId }))
        : [],
  }
}
