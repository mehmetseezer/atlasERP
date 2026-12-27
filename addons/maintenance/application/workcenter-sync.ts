/**
 * Ekipman ile iş merkezinin eşlenmesi (kural 4 ve 5, ADR-0025). İç komutlar olay tüketicilerinden, sistem kimliğiyle
 * çalışır: teknisyene üretim izni gerekmez, üretimdeki bir hata bakım kaydını engellemez.
 */
import { AuthorizationError, sourceText } from '@atlas/kernel'
import { defineCommand, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { changeStatus, lockEquipment } from './equipment-status.ts'
import type { EquipmentRow } from './rows.ts'
import type { MaintenanceDeps, WorkcenterState } from './deps.ts'
import { noteOrigin, openWorkOrder } from './work-order-open.ts'

export const SyncWorkcenter = defineCommand<{ readonly equipmentId: string }, void>('maintenance.sync-workcenter.v1')
export const ReportWorkcenterDown = defineCommand<{ readonly workcenterId: string; readonly code: string; readonly reason: string }, void>('maintenance.report-workcenter-down.v1')

function assertSystem(ctx: HandlerContext) {
  if (ctx.principal?.kind !== 'system') throw new AuthorizationError(sourceText('Bu işlem yalnızca olay tüketicilerine açıktır.'))
}

/** İş merkezinin olması gereken durum: bağlı ekipmanlardan biri arızalıysa arızalı, bakımdaysa bakımda. */
export function workcenterState(equipment: ReadonlyArray<Pick<EquipmentRow, 'status'>>): WorkcenterState {
  if (equipment.some((e) => e.status === 'down')) return 'down'
  return equipment.some((e) => e.status === 'in_maintenance') ? 'maintenance' : 'active'
}

/** Arızası bildirilen iş merkezinde hangi ekipman: en kritik olan, eşitse kodu küçük olan */
export const firstSuspect = <T extends Pick<EquipmentRow, 'criticality' | 'code'>>(equipment: readonly T[]): T | undefined =>
  [...equipment].sort((a, b) => (a.criticality + a.code < b.criticality + b.code ? -1 : 1))[0]

export function workcenterCommandHandlers(deps: MaintenanceDeps) {
  const sync: CommandHandlerRegistration<{ equipmentId: string }, void> = {
    command: SyncWorkcenter,
    access: { permission: 'maintenance.equipment.update' },
    async handle({ equipmentId }, ctx) {
      assertSystem(ctx)
      const workcenters = deps.s.workcenters()
      const equipment = await deps.t.equipmentList.findOne({ id: equipmentId })
      if (!workcenters || !equipment?.workcenter_id) return
      const linked = (await deps.t.equipmentList.find({ workcenter_id: equipment.workcenter_id })).filter((e) => e.status !== 'retired')
      // Olaydaki değil bugünkü durum uygulanır; geciken ya da sırası değişen olay iş merkezini yanlış bırakmaz.
      const to = workcenterState(linked)
      const now = await workcenters.state(equipment.workcenter_id)
      if (now === null || now === to) return
      const cause = linked.find((e) => e.status === 'down') ?? linked.find((e) => e.status === 'in_maintenance')
      await workcenters.move(equipment.workcenter_id, to, cause ? sourceText('Bakım: {code} {down_reason}', { code: cause.code, down_reason: cause.down_reason }).trim().slice(0, 200) : '')
    },
  }

  const down: CommandHandlerRegistration<{ workcenterId: string; code: string; reason: string }, void> = {
    command: ReportWorkcenterDown,
    access: { permission: 'maintenance.work-order.create' },
    async handle(input, ctx) {
      assertSystem(ctx)
      const linked = (await deps.t.equipmentList.find({ workcenter_id: input.workcenterId })).filter((e) => e.status !== 'retired')
      // Duran ekipman varsa olay bakımın kendi değişikliğidir ya da arıza zaten izleniyordur (kural 5).
      if (!linked.length || linked.some((e) => e.status !== 'operational')) return
      if ((await deps.s.workcenters()?.state(input.workcenterId)) !== 'down') return
      const suspect = firstSuspect(linked)!
      const equipment = await lockEquipment(deps, suspect.id)
      const open = (await deps.t.workOrders.find({ equipment_id: equipment.id, type: 'corrective' })).some((w) => !['done', 'verified', 'cancelled'].includes(w.status))
      if (open) return
      const reason = input.reason || 'neden belirtilmedi'
      const order = await openWorkOrder(deps, ctx, {
        subject: sourceText('{code} iş merkezi arızalı: {reason}', { code: input.code, reason }),
        equipmentId: equipment.id,
        type: 'corrective',
        priority: equipment.criticality === 'A' ? 'urgent' : 'high',
        status: 'scheduled',
        plannedStart: localDate(ctx.now()),
        description: linked.length > 1 ? sourceText('İş merkezine bağlı {count} ekipman var; arızalı olan başkasıysa ekipmanı değiştirin.', { count: linked.length }) : '',
      })
      await noteOrigin(ctx, order, sourceText('Üretimde iş merkezi arızalı işaretlenince açıldı.'))
      await changeStatus(deps, ctx, equipment, { to: 'down', reason, workOrderId: order.id })
    },
  }
  return [sync, down]
}
