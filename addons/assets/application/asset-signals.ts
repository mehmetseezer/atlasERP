/**
 * Sabit kıymetler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { AssetInServiceV1, type AssetDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type AssetSignal = 'create' | 'update' | 'commission'

export async function signalAsset(ctx: HandlerContext, on: AssetSignal, after: AssetDto, _before?: AssetDto): Promise<void> {
  if (on === 'commission')
    ctx.publish(AssetInServiceV1, { assetId: after.id, classId: after.classId, ...(after.inServiceDate !== null ? { inServiceDate: after.inServiceDate } : {}), acquisitionCost: after.acquisitionCost }, { aggregateId: after.id })
}
