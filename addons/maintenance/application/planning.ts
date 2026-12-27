/**
 * Bakım planlarının çalışması (kural 1 ve 2, kabul 1 ve 2). Takvim planı her sabah (05.30, ATLAS_MAINTENANCE_PLAN_CRON),
 * sayaç planı okuma girilince denetlenir; "Planları çalıştır" düğmesi ikisini de hemen yapar. Aynı planın açık iş emri
 * varken yenisi açılmaz. Hedef, iş emri bitince ya da iptal edilince ilerler.
 */
import { __, sourceText } from '@atlas/kernel'
import { defineJob, localDate, type CommandHandlerRegistration, type HandlerContext, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { RunPlans, type PlanRunDto, type WorkOrderPriority } from '../contracts/index.ts'
import { addDays, isDue, nextDueDate, nextDueTotal, reached, type IntervalUnit } from '../domain/schedule.ts'
import { teamPeople } from './access.ts'
import { OPEN } from './equipment-status.ts'
import type { PlanRow } from './rows.ts'
import type { MaintenanceDeps } from './deps.ts'
import { loadSettings } from './settings.ts'
import { noteOrigin, openWorkOrder } from './work-order-open.ts'
import type { WorkOrderRow } from './work-order-row.ts'

const Job = defineJob<void>('maintenance.plans')

/** Günü ya da eşiği gelen planın iş emrini açar; açılmazsa undefined. */
async function runPlan(deps: MaintenanceDeps, ctx: HandlerContext, plan: PlanRow, today: string, leadDays: number): Promise<WorkOrderRow | undefined> {
  if (plan.status !== 'active') return undefined
  let dueOn = plan.next_due_on
  let reason = ''
  if (plan.basis === 'meter') {
    const meter = plan.meter_id ? await deps.t.meters.findOne({ id: plan.meter_id }) : undefined
    if (!meter?.total_value || !plan.next_due_meter || !reached(meter.total_value, plan.next_due_meter)) return undefined
    dueOn = today
    reason = __('{name}: toplam {total_value}, eşik {next_due_meter}.', { name: meter.name, total_value: meter.total_value, next_due_meter: plan.next_due_meter })
  } else if (!dueOn || !isDue(dueOn, today, leadDays)) return undefined
  if ((await deps.t.workOrders.find({ plan_id: plan.id })).some((w) => OPEN.includes(w.status))) return undefined
  const equipment = await deps.t.equipmentList.findOne({ id: plan.equipment_id })
  if (!equipment || equipment.status === 'retired') return undefined
  const parts = await deps.t.planLines.find({ plan_id: plan.id }, { orderBy: [['sequence', 'asc']] })
  const order = await openWorkOrder(deps, ctx, {
    subject: plan.name,
    equipmentId: plan.equipment_id,
    type: 'preventive',
    priority: plan.priority as WorkOrderPriority,
    status: 'scheduled',
    teamId: plan.team_id,
    technicianId: plan.technician_id,
    plannedStart: dueOn! < today ? today : dueOn,
    estimatedMinutes: plan.estimated_minutes,
    checklistId: plan.checklist_id,
    stopsEquipment: plan.stops_equipment === 1,
    description: plan.notes,
    planId: plan.id,
    dueOn: dueOn!,
    parts: parts.map((p) => ({ variantId: p.variant_id, partName: p.part_name, qty: p.qty })),
  })
  await noteOrigin(ctx, order, sourceText('"{name}" planından açıldı. {reason}', { name: plan.name, reason }).trim())
  return order
}

/** Bir sayacın planları; okuma girilince çalışır. */
export async function runMeterPlans(deps: MaintenanceDeps, ctx: HandlerContext, meterId: string): Promise<void> {
  const { leadDays } = await loadSettings(deps.t.settings)
  for (const plan of await deps.t.plans.find({ meter_id: meterId, status: 'active', basis: 'meter' })) await runPlan(deps, ctx, plan, localDate(ctx.now()), leadDays)
}

/** Planın hedefi iş emri bitince ya da atlanınca (iptal) ilerler. */
export async function advancePlan(deps: MaintenanceDeps, ctx: HandlerContext, order: WorkOrderRow, outcome: 'done' | 'skipped'): Promise<void> {
  const plan = order.plan_id ? await deps.t.plans.lockForUpdate({ id: order.plan_id }) : undefined
  if (!plan) return
  const today = localDate(ctx.now())
  const basis = outcome === 'done' ? (await loadSettings(deps.t.settings)).dueBasis : 'plan'
  const patch: Partial<PlanRow> = { updated_at: ctx.now().toISOString() }
  if (outcome === 'done') patch.last_done_on = today
  if (plan.basis === 'calendar' && plan.interval_count && plan.interval_unit) {
    const due = order.due_on ?? plan.next_due_on ?? today
    patch.next_due_on = nextDueDate({ due, count: plan.interval_count, unit: plan.interval_unit as IntervalUnit }, today, basis)
  }
  const meter = plan.basis === 'meter' && plan.meter_id ? await deps.t.meters.findOne({ id: plan.meter_id }) : undefined
  if (meter && plan.meter_interval) {
    const total = meter.total_value ?? '0'
    if (outcome === 'done') patch.last_done_meter = total
    patch.next_due_meter = nextDueTotal({ due: plan.next_due_meter ?? total, interval: plan.meter_interval }, total, basis)
  }
  await deps.t.plans.updateVersioned({ id: plan.id }, plan.version, patch)
}

/** Hedef tarihi dün geçen planlı bakım, ekip şefine bir kez bildirilir. */
async function warnOverdue(deps: MaintenanceDeps, ctx: HandlerContext, today: string): Promise<void> {
  for (const order of await deps.t.workOrders.find({ due_on: addDays(today, -1) })) {
    if (!OPEN.includes(order.status)) continue
    const { manager } = await teamPeople(deps.t, order.team_id)
    if (manager)
      await ctx.notifications.notify([manager], {
        kind: 'maintenance.work-order-overdue',
        title: sourceText('Planlı bakım gecikti'),
        body: `${order.number} · ${order.subject}`,
        link: `/maintenance/work-orders/${order.id}`,
        resource: { type: 'maintenance.work-order', id: order.id },
      })
  }
}

export function planRunHandler(deps: MaintenanceDeps): CommandHandlerRegistration<Record<string, never>, PlanRunDto> {
  return {
    command: RunPlans,
    access: { permission: 'maintenance.plan.run' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const { leadDays } = await loadSettings(deps.t.settings)
      const opened: string[] = []
      for (const plan of await deps.t.plans.find({ status: 'active' }, { orderBy: [['name', 'asc']] })) {
        const order = await runPlan(deps, ctx, plan, today, leadDays)
        if (order) opened.push(order.number)
      }
      if (ctx.principal?.kind === 'system') await warnOverdue(deps, ctx, today)
      return { opened }
    },
  }
}

export const planJob: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(RunPlans, {})
    },
  },
  schedule: (cron) => ({ name: 'maintenance.plans', job: Job, cron }),
}
