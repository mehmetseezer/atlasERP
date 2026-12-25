/**
 * İş merkezleri: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { WorkcenterDownV1, WorkcenterUpV1, type WorkcenterDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type WorkcenterSignal = 'create' | 'update' | 'down' | 'maintain' | 'up' | 'close'

export async function signalWorkcenter(ctx: HandlerContext, on: WorkcenterSignal, after: WorkcenterDto, _before?: WorkcenterDto): Promise<void> {
  if (on === 'down')
    ctx.publish(WorkcenterDownV1, { workcenterId: after.id, code: after.code, ...(after.downReason ? { downReason: after.downReason } : {}) }, { aggregateId: after.id })
  if (on === 'up')
    ctx.publish(WorkcenterUpV1, { workcenterId: after.id, code: after.code }, { aggregateId: after.id })
}
