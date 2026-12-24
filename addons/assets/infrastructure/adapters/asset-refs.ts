/** Sabit kıymetler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import { GetVendorBill as FinanceGetVendorBill } from '@atlas/addon-finance/contracts'
import type { AssetRefs } from '../../application/asset.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const assetRefs = (t: Pick<AssetsTables, 'classes' | 'locations'>, bus: () => QueryBus): AssetRefs => ({
  classId: (id) => t.classes.findOne({ id }),
  locationId: (id) => t.locations.findOne({ id }),
  custodianUserId: (id) => bus().ask(BaseGetUser, { id }),
  vendorBillId: (id) => bus().ask(FinanceGetVendorBill, { id }),
  classIdValues: async (id) => {
    const r = await t.classes.findOne({ id })
    return r && { label: r.name, defaultLifeMonths: r.default_life_months, defaultMethod: r.default_method }
  },
})
