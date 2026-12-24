/** Bekleyen edinimler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetVendorBill as FinanceGetVendorBill } from '@atlas/addon-finance/contracts'
import type { PendingAcquisitionRefs } from '../../application/pending-acquisition.ts'

export const pendingAcquisitionRefs = (bus: () => QueryBus): PendingAcquisitionRefs => ({
  vendorBillId: (id) => bus().ask(FinanceGetVendorBill, { id }),
})
