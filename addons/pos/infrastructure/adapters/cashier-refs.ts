/** Kasiyer yetkileri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { CashierRefs } from '../../application/cashier.ts'
import type { PosTables } from '../../application/tables.ts'

export const cashierRefs = (t: Pick<PosTables, 'stores'>, bus: () => QueryBus): CashierRefs => ({
  storeId: (id) => t.stores.findOne({ id }),
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
