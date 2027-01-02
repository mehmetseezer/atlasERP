/** product ve base sözleşmeleri (Bölüm 4.4: başka modül yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetCompany, ListColleagues } from '@atlas/addon-base/contracts'
import { ConvertProductQuantity, FindProducts, GetProduct, GetProductByBarcode, type ProductInfoDto } from '@atlas/addon-product/contracts'
import type { Catalog, StockProduct } from '../../application/ports/catalog.ts'

const toProduct = (p: ProductInfoDto): StockProduct => ({ variantId: p.variantId, code: p.code, name: p.name, type: p.type, uomCode: p.uomCode, tracking: p.tracking, canBeManufactured: p.canBeManufactured })

export function catalog(bus: () => QueryBus): Catalog {
  return {
    async product(variantId) {
      try {
        return toProduct(await bus().ask(GetProduct, { variantId }))
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async byBarcode(barcode) {
      try {
        const hit = await bus().ask(GetProductByBarcode, { barcode })
        return { product: toProduct(hit.product), uomCode: hit.uomCode, qty: hit.qty }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async find(search) {
      const rows = await bus().ask(FindProducts, { ...(search ? { search } : {}), limit: 10_000 })
      return rows
        .filter((p) => p.type === 'stockable').map(toProduct)
    },
    convert: async (variantId, quantity, from, to) =>
      from === to ? quantity : (await bus().ask(ConvertProductQuantity, { variantId, quantity, from, to })).quantity,
    currencyCode: async () => (await bus().ask(GetCompany, {})).currencyCode,
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
    async company() {
      const c = await bus().ask(GetCompany, {})
      return {
        legalName: c.legalName,
        tradeName: c.tradeName,
        address: c.address,
        phone: c.phone,
        email: c.email,
        taxOffice: c.taxOffice,
        taxNumber: c.taxNumber,
        mersisNo: c.mersisNo,
        logoUrl: c.logoUrl,
      }
    },
  }
}
