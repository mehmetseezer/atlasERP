/** Elden çıkarmalar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { DisposalRefs } from '../../application/disposal.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const disposalRefs = (t: Pick<AssetsTables, 'assets'>): DisposalRefs => ({
  assetId: (id) => t.assets.findOne({ id }),
})
