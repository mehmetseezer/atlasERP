/** Fişler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ReceiptRefs } from '../../application/receipt.ts'
import type { PosTables } from '../../application/tables.ts'

export const receiptRefs = (t: Pick<PosTables, 'stores'>, bus: () => QueryBus): ReceiptRefs => ({
  storeId: (id) => t.stores.findOne({ id }),
  cashierId: (id) => bus().ask(BaseGetUser, { id }),
})
