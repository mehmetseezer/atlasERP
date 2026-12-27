/**
 * Ekipman durumu ve duruş kaydı birlikte değişir (kural 6, ADR-0025): durunca bir duruş açılır, çalışınca kapanır.
 * Düğmeler, iş emri ve arıza bildirimi aynı işlevi kullanır; olay ve bildirim de buradan çıkar.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { EquipmentDownV1, EquipmentUpV1, type EquipmentStatus } from '../contracts/index.ts'
import { teamPeople } from './access.ts'
import type { EquipmentRow } from './rows.ts'
import type { MaintenanceDeps } from './deps.ts'
import type { WorkOrderRow } from './work-order-row.ts'

const RESOURCE = 'maintenance.equipment'
export const RUNNING = ['in_progress', 'waiting_parts']
export const OPEN = ['draft', 'scheduled', ...RUNNING]

export interface StatusChange {
  readonly to: EquipmentStatus
  readonly reason?: string
  /** Duruşu bitirecek iş emri */
  readonly workOrderId?: string
  /** Duruş bildirimle başladıysa bildirim anı */
  readonly since?: string
  /** Ekrandan gelen sürüm; kurallardan gelen değişiklikte kaydın kendi sürümü */
  readonly version?: number
}

export const openDowntime = (deps: MaintenanceDeps, equipmentId: string) => deps.t.downtimes.findOne({ equipment_id: equipmentId, ended_at: null })

export async function lockEquipment(deps: MaintenanceDeps, id: string): Promise<EquipmentRow> {
  const row = await deps.t.equipmentList.lockForUpdate({ id })
  if (!row) throw new NotFoundError(__('Ekipman bulunamadı.'))
  return row
}

/** Kullanımdan kalkan ekipmana yeni iş açılmaz. */
export async function assertInUse(deps: MaintenanceDeps, equipmentId: string): Promise<EquipmentRow> {
  const row = await deps.t.equipmentList.findOne({ id: equipmentId })
  if (!row) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'equipmentId', message: __('kayıt bulunamadı') }])
  if (row.status === 'retired') throw new ValidationError(__('Geçersiz girdi'), [{ path: 'equipmentId', message: __('kullanımdan kaldırılmış ekipman seçilemez') }])
  return row
}

export async function changeStatus(deps: MaintenanceDeps, ctx: HandlerContext, before: EquipmentRow, change: StatusChange): Promise<EquipmentRow> {
  const now = ctx.now().toISOString()
  const stopped = change.to === 'down' || change.to === 'in_maintenance'
  const patch = { status: change.to, down_reason: stopped ? (change.reason ?? before.down_reason) : '', updated_at: now }
  const version = await deps.t.equipmentList.updateVersioned({ id: before.id }, change.version ?? before.version, patch)
  const after: EquipmentRow = { ...before, ...patch, version }

  const open = await openDowntime(deps, before.id)
  if (!stopped) {
    if (open) await deps.t.downtimes.update({ id: open.id }, { ended_at: now })
  } else if (!open)
    await deps.t.downtimes.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      equipment_id: before.id,
      kind: change.to === 'down' ? 'breakdown' : 'maintenance',
      reason: patch.down_reason,
      work_order_id: change.workOrderId ?? null,
      started_at: change.since && change.since < now ? change.since : now,
      ended_at: null,
    })
  else if (change.workOrderId && !open.work_order_id) await deps.t.downtimes.update({ id: open.id }, { work_order_id: change.workOrderId })

  if (stopped)
    ctx.publish(
      EquipmentDownV1,
      { equipmentId: after.id, code: after.code, criticality: after.criticality as 'A' | 'B' | 'C', planned: change.to === 'in_maintenance', ...(after.down_reason ? { downReason: after.down_reason } : {}) },
      { aggregateId: after.id }
    )
  else if (before.status === 'down' || before.status === 'in_maintenance') ctx.publish(EquipmentUpV1, { equipmentId: after.id, code: after.code }, { aggregateId: after.id })

  if (change.to === 'down' && after.criticality === 'A') {
    const { manager } = await teamPeople(deps.t, after.team_id)
    if (manager)
      await ctx.notifications.notify([manager], {
        kind: 'maintenance.critical-equipment-down',
        title: sourceText('Kritik ekipman arızalı'),
        body: [`${after.code} · ${after.name}`, after.down_reason].filter(Boolean).join(': '),
        link: `/maintenance/equipment-list/${after.id}`,
        resource: { type: RESOURCE, id: after.id },
      })
  }
  return after
}

const stoppingOrders = async (deps: MaintenanceDeps, equipmentId: string, except?: string): Promise<WorkOrderRow[]> =>
  (await deps.t.workOrders.find({ equipment_id: equipmentId })).filter((w) => w.stops_equipment === 1 && w.id !== except && RUNNING.includes(w.status))

/** Düğmelerin denetimi: süren iş varken ekipman çalıştırılamaz, açık iş emri varken kullanımdan kaldırılamaz. */
export async function assertManual(deps: MaintenanceDeps, row: EquipmentRow, step: string): Promise<void> {
  if (step === 'up') {
    const [running] = await stoppingOrders(deps, row.id)
    if (running) throw new ConflictError(__('{number} sürüyor; ekipman iş emri tamamlanınca kendiliğinden çalışır duruma geçer.', { number: running.number }))
  }
  if (step === 'retire') {
    const open = (await deps.t.workOrders.find({ equipment_id: row.id })).find((w) => OPEN.includes(w.status))
    if (open) throw new ConflictError(__('{number} açık; önce tamamlayın ya da iptal edin.', { number: open.number }))
  }
}

/** İş emri başlar: arıza işinde ekipman arızalı, planlı işte bakımda olur. Zaten duran ekipmanın duruşu sürer. */
export async function stopFor(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow, since?: string): Promise<void> {
  const row = await lockEquipment(deps, order.equipment_id)
  if (row.status === 'retired') throw new ConflictError(__('{code} kullanımdan kaldırılmış; iş emri başlatılamaz.', { code: row.code }))
  if (row.status === 'operational')
    await changeStatus(deps, ctx, row, { to: order.type === 'corrective' ? 'down' : 'in_maintenance', reason: `${order.number} · ${order.subject}`.slice(0, 200), workOrderId: order.id, ...(since ? { since } : {}) })
  else if (order.type === 'corrective') {
    const open = await openDowntime(deps, row.id)
    if (open && !open.work_order_id) await deps.t.downtimes.update({ id: open.id }, { work_order_id: order.id })
  }
}

/**
 * İş emri biter: ekipmanı durduran başka iş kalmadıysa çalışır duruma geçer. Arızalı ekipman, arızanın iş emri açıkken
 * başka bir bakımın bitmesiyle çalışmaz.
 */
export async function releaseFor(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow): Promise<void> {
  const row = await lockEquipment(deps, order.equipment_id)
  if (row.status !== 'down' && row.status !== 'in_maintenance') return
  if ((await stoppingOrders(deps, row.id, order.id)).length) return
  const open = await openDowntime(deps, row.id)
  const owner = open?.work_order_id && open.work_order_id !== order.id ? await deps.t.workOrders.findOne({ id: open.work_order_id }) : undefined
  if (owner && OPEN.includes(owner.status)) return
  if (row.status === 'down' && order.type !== 'corrective') return
  await changeStatus(deps, ctx, row, { to: 'operational' })
}
