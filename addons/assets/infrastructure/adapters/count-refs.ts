/** Kıymet sayımları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { CountRefs } from '../../application/count.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const countRefs = (t: Pick<AssetsTables, 'locations'>, bus: () => QueryBus): CountRefs => ({
  locationId: (id) => t.locations.findOne({ id }),
  counterUserId: (id) => bus().ask(BaseGetUser, { id }),
})
