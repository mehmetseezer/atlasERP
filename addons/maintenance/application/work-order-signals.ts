/**
 * Bakım iş emirleri: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { WorkorderDoneV1, type WorkOrderDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type WorkOrderSignal = 'create' | 'update' | 'schedule' | 'start' | 'wait' | 'resume' | 'complete' | 'verify' | 'cancel'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: WorkOrderDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.subject].filter(Boolean).join(' · '),
      link: `/maintenance/work-orders/${record.id}`,
      resource: { type: 'maintenance.work-order', id: record.id },
    })
}

export async function signalWorkOrder(ctx: HandlerContext, on: WorkOrderSignal, after: WorkOrderDto, before?: WorkOrderDto): Promise<void> {
  if (on === 'complete')
    ctx.publish(WorkorderDoneV1, { workOrderId: after.id, number: after.number, equipmentId: after.equipmentId, type: after.type, ...(after.downtimeMinutes !== null ? { downtimeMinutes: after.downtimeMinutes } : {}), ...(after.laborCost !== null ? { laborCost: after.laborCost } : {}), ...(after.partsCost !== null ? { partsCost: after.partsCost } : {}) }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.technicianId], 'maintenance.work-order-assigned', sourceText('Size bakım iş emri atandı'), after)
  if (before && before.technicianId !== after.technicianId) await notify(ctx, [before.technicianId, after.technicianId], 'maintenance.work-order-reassigned', sourceText('Bakım iş emrinin teknisyeni değişti'), after)
}
