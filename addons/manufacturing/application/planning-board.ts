/** Planlama tahtası (ADR-0018): çizelge okunurken hesaplanır; yalnızca sabitlenen gün ve değiştirilen iş merkezi saklanır. */
import { ConcurrencyError, DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, openStates, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPlanningBoard,
  ScheduleOperation,
  WorkOrderMachine,
  type OperationStatus,
  type PlannedOperationDto,
  type PlanningBoardDto,
  type ScheduleOperationInput,
  type WorkOrderDto,
  type WorkOrderStatus,
} from '../contracts/index.ts'
import { MINUTES, QTY, format, parse } from '../domain/decimal.ts'
import { fromDay, toDay } from '../domain/mrp.ts'
import { dayCapacity, remainingMinutes, schedule, type WorkWeek } from '../domain/schedule.ts'
import type { ProductionDeps } from './ports.ts'
import type { WoOperationRow } from './production-rows.ts'
import { missingOf, planOf, workedMinutes } from './production.ts'
import type { WorkcenterRow } from './rows.ts'
import { toWorkOrder, writeWorkOrder } from './work-order.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DEFAULT_DAYS = 14
const MAX_DAYS = 42

/** Planlanan iş emrinde rota adımı, serbest iş emrinde operasyon satırı */
type Step = Pick<WoOperationRow, 'sequence' | 'name' | 'workcenter_id' | 'setup_minutes' | 'run_minutes' | 'efficiency' | 'duration_minutes' | 'running_since' | 'started_at'> & { status: OperationStatus }

const NOT_STARTED: ReadonlySet<string> = new Set(['pending', 'ready'])
const isStopped = (center: WorkcenterRow) => center.status === 'down' || center.status === 'maintenance'

export function planningBoardQueryHandlers(deps: ProductionDeps) {
  const board: QueryHandlerRegistration<{ from?: string; days?: number }, PlanningBoardDto> = {
    query: GetPlanningBoard,
    access: { permission: 'manufacturing.work-order.read' },
    validate(input) {
      const r = new InputReader(input ?? {})
      const from = r.text('from', { pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') })
      const days = r.int('days', { min: 1, max: MAX_DAYS })
      r.done()
      return { ...(from ? { from } : {}), ...(days ? { days } : {}) }
    },
    async handle(input, ctx) {
      const { t } = deps
      const now = ctx.now().toISOString()
      const today = localDate(ctx.now())
      const first = toDay(input.from ?? today)
      const days = Array.from({ length: input.days ?? DEFAULT_DAYS }, (_, i) => fromDay(first + i))
      const orders = await t.workOrders.select({ where: { status: { in: openStates(WorkOrderMachine) } }, orderBy: [['planned_end', 'asc'], ['number', 'asc']] })
      const ids = orders.map((o) => o.id)
      const planned = orders.filter((o) => o.status === 'planned')
      const routings = [...new Set(planned.flatMap((o) => o.routing_id ?? []))]
      const [centers, holidays, plans, operations, materials, lines] = await Promise.all([
        t.workcenters.find({}, { orderBy: [['code', 'asc']] }),
        deps.calendar.holidays(),
        ids.length ? t.opPlans.select({ where: { work_order_id: { in: ids } } }) : [],
        ids.length ? t.woOperations.select({ where: { work_order_id: { in: ids } }, orderBy: [['sequence', 'asc']] }) : [],
        ids.length ? t.woMaterials.select({ where: { work_order_id: { in: ids } } }) : [],
        routings.length ? t.routingLines.select({ where: { routing_id: { in: routings } }, orderBy: [['sequence', 'asc']] }) : [],
      ])
      const centerOf = new Map(centers.map((c) => [c.id, c]))
      const short = new Set(materials.filter((m) => missingOf(m) > 0n).map((m) => `${m.work_order_id}|${m.operation_no ?? ''}`))

      const out: PlannedOperationDto[] = []
      const undated: WorkOrderDto[] = []
      const load = new Map<string, bigint>()
      for (const o of orders) {
        const own = new Map(plans.filter((p) => p.work_order_id === o.id).map((p) => [p.sequence, p]))
        const steps: Step[] =
          o.status === 'planned'
            ? lines
                .filter((l) => l.routing_id === o.routing_id)
                .map((l) => {
                  const center = centerOf.get(own.get(l.sequence)?.workcenter_id ?? l.workcenter_id)!
                  return { sequence: l.sequence, name: l.name, workcenter_id: center.id, setup_minutes: l.setup_minutes, run_minutes: l.run_minutes, efficiency: center.efficiency, duration_minutes: '0', running_since: null, started_at: null, status: 'pending' }
                })
            : operations.filter((op) => op.work_order_id === o.id && op.status !== 'done').map((op) => ({ ...op, status: op.status as OperationStatus }))
        if (!steps.length) continue
        const placed = schedule({
          today,
          ...(o.planned_start ? { start: o.planned_start } : {}),
          ...(o.planned_end ? { end: o.planned_end } : {}),
          steps: steps.map((s) => {
            const center = centerOf.get(s.workcenter_id)!
            const pin = own.get(s.sequence)?.start_date
            return {
              sequence: s.sequence,
              minutes: remainingMinutes(planOf(s, parse(o.qty_planned, QTY)), workedMinutes(s, now)),
              capacity: (date) => dayCapacity({ capacity: parse(center.capacity_hours, MINUTES) * 60n, week: center.work_week as WorkWeek }, date, holidays.days),
              ...(center.supplier_id ? { leadDays: Math.max(0, (center.lead_days ?? 0) - (s.started_at ? toDay(today) - toDay(localDate(new Date(s.started_at))) : 0)) } : {}),
              ...(pin && NOT_STARTED.has(s.status) ? { pinned: pin } : {}),
            }
          }),
        })
        if (!placed) {
          undated.push(toWorkOrder(o))
          continue
        }
        for (const [i, s] of steps.entries()) {
          const slot = placed[i]!
          const center = centerOf.get(s.workcenter_id)!
          for (const d of slot.days) load.set(`${center.id}|${d.date}`, (load.get(`${center.id}|${d.date}`) ?? 0n) + d.minutes)
          if (!slot.days.some((d) => d.date >= days[0]! && d.date <= days.at(-1)!)) continue
          const last = i === steps.length - 1
          out.push({
            workOrderId: o.id,
            number: o.number,
            version: o.version,
            variantId: o.variant_id,
            orderStatus: o.status as WorkOrderStatus,
            sequence: s.sequence,
            name: s.name,
            workcenterId: center.id,
            status: s.status,
            pinned: !!own.get(s.sequence)?.start_date && NOT_STARTED.has(s.status),
            movable: NOT_STARTED.has(s.status),
            days: slot.days.map((d) => ({ date: d.date, minutes: format(d.minutes, MINUTES) })),
            warnings: [
              ...(o.planned_end && slot.days.at(-1)!.date > o.planned_end ? (['late'] as const) : []),
              ...(isStopped(center) ? (['stopped'] as const) : []),
              ...(slot.pushed ? (['pushed'] as const) : []),
              // Operasyona bağlı olmayan malzeme üretim bildiriminde, yani son adımda gerekir.
              ...(short.has(`${o.id}|${s.sequence}`) || (last && short.has(`${o.id}|`)) ? (['missing'] as const) : []),
            ],
          })
        }
      }
      return {
        today,
        days,
        operations: out,
        undated,
        holidaysKnown: holidays.known,
        workcenters: centers
          .filter((c) => c.status !== 'closed' || out.some((x) => x.workcenterId === c.id))
          .map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            status: c.status,
            subcontract: !!c.supplier_id,
            days: days.map((date) => {
              const capacity = c.supplier_id ? 0n : dayCapacity({ capacity: parse(c.capacity_hours, MINUTES) * 60n, week: c.work_week as WorkWeek }, date, holidays.days)
              const used = load.get(`${c.id}|${date}`) ?? 0n
              return { date, load: format(used, MINUTES), capacity: format(capacity, MINUTES), over: used > capacity }
            }),
          })),
      }
    },
  }
  return [board]
}

export function planningBoardCommandHandlers(deps: ProductionDeps) {
  const move: CommandHandlerRegistration<ScheduleOperationInput, WorkOrderDto> = {
    command: ScheduleOperation,
    access: { permission: 'manufacturing.work-order.schedule' },
    validate(input) {
      const r = new InputReader(input)
      const workOrderId = r.text('workOrderId', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const sequence = r.int('sequence', { required: true, min: 1 }) ?? 0
      const startDate = r.text('startDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') })
      const workcenterId = r.text('workcenterId', { pattern: ID })
      r.done()
      return { workOrderId, version, sequence, ...(startDate ? { startDate } : {}), ...(workcenterId ? { workcenterId } : {}) }
    },
    async handle(input, ctx) {
      const { t } = deps
      const wo = await t.workOrders.lockForUpdate({ id: input.workOrderId })
      if (!wo) throw new NotFoundError(__('İş emri bulunamadı.'))
      if (wo.version !== input.version) throw new ConcurrencyError(__('İş emri siz çalışırken değişti; sayfayı yenileyin.'))
      if (!(openStates(WorkOrderMachine) as readonly string[]).includes(wo.status)) throw new DomainError(__('Kapanmış iş emri planlanamaz.'))
      if (input.startDate && input.startDate < localDate(ctx.now())) throw new ValidationError(__('Geçmiş bir güne plan yapılamaz.'), [])

      const plan = await t.opPlans.findOne({ work_order_id: wo.id, sequence: input.sequence })
      const op = wo.status === 'planned' ? undefined : await t.woOperations.findOne({ work_order_id: wo.id, sequence: input.sequence })
      const line = wo.status === 'planned' && wo.routing_id ? await t.routingLines.findOne({ routing_id: wo.routing_id, sequence: input.sequence }) : undefined
      const step = op ?? line
      if (!step) throw new NotFoundError(__('Operasyon bulunamadı.'))
      if (op && !NOT_STARTED.has(op.status)) throw new DomainError(__('"{name}" operasyonu başladı; planı değişmez.', { name: op.name }))

      const from = op ? op.workcenter_id : (plan?.workcenter_id ?? step.workcenter_id)
      let center = from
      if (input.workcenterId && input.workcenterId !== from) {
        if (op?.supplier_id) throw new DomainError(__('Serbest bırakılmış fason operasyonun fasoncusu değişmez; hizmet siparişi ona açıldı.'))
        const [old, next] = [await t.workcenters.findOne({ id: from }), await t.workcenters.findOne({ id: input.workcenterId })]
        if (!next || next.status === 'closed') throw new ValidationError(__('İş merkezi bulunamadı ya da kullanım dışı.'), [])
        if (old?.supplier_id || next.supplier_id) throw new DomainError(__('Fason operasyon ile iç operasyon arasında geçiş tahtadan yapılamaz; rotayı değiştirin.'))
        center = next.id
        if (op) await t.woOperations.update({ id: op.id }, { workcenter_id: next.id, efficiency: next.efficiency, cost_per_hour: next.cost_per_hour })
      }
      const values = { start_date: input.startDate ?? null, workcenter_id: line && center !== line.workcenter_id ? center : null }
      if (!values.start_date && !values.workcenter_id) await t.opPlans.delete({ work_order_id: wo.id, sequence: input.sequence })
      else if (plan) await t.opPlans.update({ id: plan.id }, values)
      else await t.opPlans.insert({ id: ctx.newId(), company_id: ctx.companyId!, work_order_id: wo.id, sequence: input.sequence, ...values })

      const name = center === from ? '' : sourceText(' ve "{name}" iş merkezine alındı', { name: (await t.workcenters.findOne({ id: center }))!.name })
      await ctx.activity.note(
        'manufacturing.work-order',
        wo.id,
        input.startDate ? sourceText('"{name}" operasyonu {reverse} gününe planlandı{name2}.', { name: step.name, reverse: input.startDate.split('-').reverse().join('.'), name2: name }) : sourceText('"{name}" operasyonunun sabit günü kaldırıldı{name2}.', { name: step.name, name2: name })
      )
      return toWorkOrder(await writeWorkOrder(deps, ctx, wo, input.version, {}))
    },
  }
  return [move]
}
