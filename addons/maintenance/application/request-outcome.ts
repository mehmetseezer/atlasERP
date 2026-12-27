/** Arıza bildiriminin iş emriyle ilişkisi: iş bitince bildirene haber gider, iptal edilince bildirim yeniden açılır. */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import type { RequestRow } from './rows.ts'
import type { MaintenanceDeps } from './deps.ts'
import type { WorkOrderRow } from './work-order-row.ts'

const RESOURCE = 'maintenance.request'

/** Bildiren kişi izinli olmasa da kendi bildirimini görür; bağlantı bildirime gider. */
export async function notifyReporter(ctx: HandlerContext, request: RequestRow, kind: string, title: string, body: string): Promise<void> {
  await ctx.notifications.notify([request.reported_by_id], {
    kind,
    title,
    body: `${request.number} · ${body}`.slice(0, 200),
    link: `/maintenance/requests/${request.id}`,
    resource: { type: RESOURCE, id: request.id },
  })
}

export async function orderDone(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow): Promise<void> {
  for (const request of await deps.t.requests.find({ work_order_id: order.id }))
    await notifyReporter(ctx, request, 'maintenance.request-done', sourceText('Bildirdiğiniz arıza giderildi'), order.resolution || order.subject)
}

export async function orderCancelled(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow): Promise<void> {
  for (const request of await deps.t.requests.find({ work_order_id: order.id })) {
    await deps.t.requests.updateVersioned({ id: request.id }, request.version, { status: 'new', work_order_id: null, updated_at: ctx.now().toISOString() })
    await ctx.activity.note(RESOURCE, request.id, sourceText('{number} iptal edildi; bildirim yeniden değerlendirme bekliyor.', { number: order.number }))
  }
}
