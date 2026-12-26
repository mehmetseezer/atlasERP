/** Ürün maliyeti (Bölüm 4.4: yalnızca adapters/ içinden): stok ortalaması, yoksa üründeki standart maliyet. */
import { AuthorizationError, NotFoundError, Quantity, UnitPrice, ValidationError, computeLine, ratio } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ConvertProductQuantity, GetProduct, GetProductTemplate } from '@atlas/addon-product/contracts'
import { GetUnitCost } from '@atlas/addon-stock/contracts'
import { LOCAL_CURRENCY } from '../../application/deps.ts'
import type { Costs, Modules } from '../../application/ports/catalog.ts'

/** İzin yoksa, kayıt silinmişse ya da birim çevrilemiyorsa maliyet bilinmiyor sayılır. */
async function optional<T>(load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError || error instanceof ValidationError) return undefined
    throw error
  }
}

export function productCosts(bus: () => QueryBus, modules: Modules): Costs {
  const unitCost = async (variantId: string, templateId: string): Promise<string | undefined> => {
    const average = modules.has('stock') ? await optional(() => bus().ask(GetUnitCost, { variantId })) : undefined
    if (average && Number(average.unitCost) > 0) return average.unitCost
    const standard = (await optional(() => bus().ask(GetProductTemplate, { id: templateId })))?.standardCost
    return standard && Number(standard) > 0 ? standard : undefined
  }
  return {
    async total({ variantId, qty, uomCode }) {
      const product = await optional(() => bus().ask(GetProduct, { variantId }))
      if (!product) return undefined
      const cost = await unitCost(variantId, product.templateId)
      if (!cost) return undefined
      const inStockUnit =
        uomCode === product.uomCode
          ? qty
          : (await optional(() => bus().ask(ConvertProductQuantity, { variantId, quantity: qty, from: uomCode, to: product.uomCode })))?.quantity
      if (!inStockUnit) return undefined
      return computeLine({
        quantity: Quantity.parse(inStockUnit, 'qty', 6),
        unitPrice: UnitPrice.parse(cost, LOCAL_CURRENCY),
        taxRate: ratio(0),
      }).net.toDecimalString()
    },
  }
}
