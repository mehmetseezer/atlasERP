/** Satış hedefleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TargetRefs } from '../../application/target.ts'
import type { SalesTables } from '../../application/rows.ts'

export const targetRefs = (t: Pick<SalesTables, 'teams'>, bus: () => QueryBus): TargetRefs => ({
  teamId: (id) => t.teams.findOne({ id }),
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
