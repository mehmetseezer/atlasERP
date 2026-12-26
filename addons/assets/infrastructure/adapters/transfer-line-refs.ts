/** Kıymet transferi satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { TransferLineRefs } from '../../application/transfer-line.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const transferLineRefs = (t: Pick<AssetsTables, 'assets'>): TransferLineRefs => ({
  assetId: (id) => t.assets.findOne({ id }),
})
