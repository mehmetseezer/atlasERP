/** product ve base sözleşmeleri (Bölüm 4.4: başka modül yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetCompany, ListColleagues } from '@atlas/addon-base/contracts'
import { ConvertProductQuantity, FindProducts, GetProduct } from '@atlas/addon-product/contracts'
import type { Catalog } from '../../application/ports/catalog.ts'

export function catalog(bus: () => QueryBus): Catalog {
  return {
    async product(variantId) {
      try {
        const p = await bus().ask(GetProduct, { variantId })
        return { variantId: p.variantId, code: p.code, name: p.name, type: p.type, uomCode: p.uomCode, tracking: p.tracking, canBeManufactured: p.canBeManufactured }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    async find(search) {
      const rows = await bus().ask(FindProducts, { ...(search ? { search } : {}), limit: 100 })
      return rows
        .filter((p) => p.type === 'stockable')
        .map((p) => ({ variantId: p.variantId, code: p.code, name: p.name, type: p.type, uomCode: p.uomCode, tracking: p.tracking, canBeManufactured: p.canBeManufactured }))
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
      }
    },
  }
}
