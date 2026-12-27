/**
 * İş emri düğmelerinin kuralları (Modül Kitapçığı maintenance, durum makinesi ve kural 4-7). Durum yazılmadan önce
 * çalışır; dönen kolonlar durumla birlikte kaydedilir. Ekipman, plan ve bildirim aynı transaction'da değişir.
 */
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { parse, QTY } from '../domain/decimal.ts'
import { minutesBetween, unanswered } from '../domain/work.ts'
import { openDowntime, releaseFor, stopFor } from './equipment-status.ts'
import { advancePlan } from './planning.ts'
import { orderCancelled, orderDone } from './request-outcome.ts'
import type { MaintenanceDeps } from './deps.ts'
import { loadSettings } from './settings.ts'
import { toCheck } from './work-order-check.ts'
import type { WorkOrderRow } from './work-order-row.ts'

export type WorkOrderStep = 'schedule' | 'start' | 'wait' | 'resume' | 'complete' | 'verify' | 'cancel'

export async function applyStep(deps: MaintenanceDeps, ctx: HandlerContext, step: WorkOrderStep, order: WorkOrderRow): Promise<Partial<WorkOrderRow>> {
  const now = ctx.now().toISOString()
  switch (step) {
    case 'schedule':
      if (!order.planned_start) throw new ValidationError(__('Planlamak için planlanan başlangıç tarihini girin.'), [])
      return {}
    case 'start': {
      const me = ctx.principal?.kind === 'system' ? null : (ctx.principal?.userId ?? null)
      if (order.stops_equipment === 1) await stopFor(deps, ctx, order)
      return { actual_start: order.actual_start ?? now, technician_id: order.technician_id ?? me }
    }
    case 'complete':
      return complete(deps, ctx, order, now)
    case 'verify':
      if (!(await loadSettings(deps.t.settings)).verifyStep) throw new ConflictError(__('Doğrulama adımı bakım ayarlarında kapalı.'))
      return {}
    case 'cancel':
      return cancel(deps, ctx, order)
    default:
      return {}
  }
}

async function complete(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow, now: string): Promise<Partial<WorkOrderRow>> {
  const missing = unanswered((await deps.t.workOrderChecks.find({ work_order_id: order.id })).map(toCheck))
  if (missing) throw new ValidationError(__('Kontrol listesinde {missing} zorunlu madde cevaplanmadı.', { missing }), [])
  if (order.type === 'corrective' && !order.resolution) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'resolution', message: __('arıza işinde yapılan işi yazın') }])
  // Bildirimle başlayan duruş iş emrinden önce başlar; başka bir duruşun içindeki işte yalnızca işin süresi sayılır.
  const stop = order.stops_equipment === 1 ? await openDowntime(deps, order.equipment_id) : undefined
  const from = stop?.work_order_id === order.id ? stop.started_at : (order.actual_start ?? now)
  if (stop) await releaseFor(deps, ctx, order)
  await advancePlan(deps, ctx, order, 'done')
  await orderDone(deps, ctx, order)
  return { actual_end: now, downtime_minutes: stop ? minutesBetween(from, now) : 0, labor_minutes: order.labor_minutes ?? 0, labor_cost: order.labor_cost ?? '0.00', parts_cost: order.parts_cost ?? '0.00' }
}

async function cancel(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow): Promise<Partial<WorkOrderRow>> {
  const used = (await deps.t.workOrderParts.find({ work_order_id: order.id })).some((p) => parse(p.issued_qty, QTY) > 0n)
  if (used) throw new ConflictError(__('Kullanılmış parça var; iptalden önce parçaları iade edin.'))
  const stop = await openDowntime(deps, order.equipment_id)
  if (stop?.work_order_id === order.id) {
    // Arıza giderilmedi: ekipman arızalı kalır, duruş yeni iş emrine ya da elle çalıştırmaya kadar sürer.
    if (order.type === 'corrective') await deps.t.downtimes.update({ id: stop.id }, { work_order_id: null })
    else await releaseFor(deps, ctx, order)
  }
  await advancePlan(deps, ctx, order, 'skipped')
  await orderCancelled(deps, ctx, order)
  return {}
}
