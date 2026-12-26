/** Kıymet transferleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TransferRefs } from '../../application/transfer.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const transferRefs = (t: Pick<AssetsTables, 'locations'>, bus: () => QueryBus): TransferRefs => ({
  locationId: (id) => t.locations.findOne({ id }),
  custodianUserId: (id) => bus().ask(BaseGetUser, { id }),
})
