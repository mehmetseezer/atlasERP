/** Hasar ve eksik mal: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ClaimRefs } from '../../application/claim.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const claimRefs = (t: Pick<LogisticsTables, 'orders'>, bus: () => QueryBus): ClaimRefs => ({
  orderId: (id) => t.orders.findOne({ id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
})
