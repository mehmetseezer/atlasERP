/**
 * Muayeneler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { InspectionPassedV1, InspectionFailedV1, type InspectionDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type InspectionSignal = 'create' | 'update' | 'start' | 'accept' | 'deviate' | 'reject' | 'cancel'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: InspectionDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.lotNo].filter(Boolean).join(' · '),
      link: `/quality/inspections/${record.id}`,
      resource: { type: 'quality.inspection', id: record.id },
    })
}

export async function signalInspection(ctx: HandlerContext, on: InspectionSignal, after: InspectionDto, before?: InspectionDto): Promise<void> {
  if (on === 'accept' || on === 'deviate')
    ctx.publish(InspectionPassedV1, { inspectionId: after.id, number: after.number, variantId: after.variantId, ...(after.supplierId !== null ? { supplierId: after.supplierId } : {}), ...(after.sourceType ? { sourceType: after.sourceType } : {}), ...(after.sourceId ? { sourceId: after.sourceId } : {}), ...(after.qtyAccepted !== null ? { qtyAccepted: after.qtyAccepted } : {}) }, { aggregateId: after.id })
  if (on === 'reject')
    ctx.publish(InspectionFailedV1, { inspectionId: after.id, number: after.number, variantId: after.variantId, ...(after.supplierId !== null ? { supplierId: after.supplierId } : {}), ...(after.sourceType ? { sourceType: after.sourceType } : {}), ...(after.sourceId ? { sourceId: after.sourceId } : {}), ...(after.qtyAccepted !== null ? { qtyAccepted: after.qtyAccepted } : {}), ...(after.qtyRejected !== null ? { qtyRejected: after.qtyRejected } : {}) }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.inspectorId], 'quality.inspection-waiting', sourceText('Muayene bekliyor'), after)
  if (before && before.inspectorId !== after.inspectorId) await notify(ctx, [before.inspectorId, after.inspectorId], 'quality.inspection-assigned', sourceText('Muayene size verildi'), after)
}
