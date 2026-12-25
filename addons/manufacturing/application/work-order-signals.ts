/**
 * İş emirleri: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { WorkOrderReleasedV1, WorkOrderDoneV1, type WorkOrderDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type WorkOrderSignal = 'create' | 'update' | 'release' | 'start' | 'hold' | 'resume' | 'complete' | 'cancel'

export async function signalWorkOrder(ctx: HandlerContext, on: WorkOrderSignal, after: WorkOrderDto, _before?: WorkOrderDto): Promise<void> {
  if (on === 'release')
    ctx.publish(WorkOrderReleasedV1, { workOrderId: after.id, number: after.number, variantId: after.variantId, qtyPlanned: after.qtyPlanned, warehouseId: after.warehouseId }, { aggregateId: after.id })
  if (on === 'complete')
    ctx.publish(WorkOrderDoneV1, { workOrderId: after.id, number: after.number, variantId: after.variantId, qtyPlanned: after.qtyPlanned, ...(after.qtyProduced !== null ? { qtyProduced: after.qtyProduced } : {}), ...(after.qtyScrapped !== null ? { qtyScrapped: after.qtyScrapped } : {}), warehouseId: after.warehouseId }, { aggregateId: after.id })
}
