/** Değer artışları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetVendorBill as FinanceGetVendorBill } from '@atlas/addon-finance/contracts'
import type { ImprovementRefs } from '../../application/improvement.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const improvementRefs = (t: Pick<AssetsTables, 'assets'>, bus: () => QueryBus): ImprovementRefs => ({
  assetId: (id) => t.assets.findOne({ id }),
  vendorBillId: (id) => bus().ask(FinanceGetVendorBill, { id }),
})
