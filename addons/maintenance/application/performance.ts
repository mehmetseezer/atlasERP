/** Ekipman performansı raporu; göstergelerin hesabı domain/performance.ts içindedir. */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { RunEquipmentPerformance, type EquipmentPerformanceInput, type EquipmentPerformanceRow } from '../contracts/index.ts'
import { format, sum, VALUE } from '../domain/decimal.ts'
import { performance } from '../domain/performance.ts'
import { addDays } from '../domain/schedule.ts'
import type { MaintenanceTables } from './tables.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Türkiye saatiyle günün başlangıcı */
const dayStart = (date: string) => new Date(`${date}T00:00:00+03:00`).toISOString()

export function performanceQueryHandlers(t: MaintenanceTables) {
  const run: QueryHandlerRegistration<EquipmentPerformanceInput, EquipmentPerformanceRow[]> = {
    query: RunEquipmentPerformance,
    access: { permission: 'maintenance.equipment.report' },
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { required: true, max: 10, pattern: DATE }) ?? ''
      const to = r.text('to', { required: true, max: 10, pattern: DATE }) ?? ''
      if (from && to && to < from) r.issues.push({ path: 'to', message: __('başlangıçtan önce olamaz') })
      const teamId = r.text('teamId')
      const typeId = r.text('typeId')
      r.done()
      return { from, to, ...(teamId ? { teamId } : {}), ...(typeId ? { typeId } : {}) }
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const today = localDate(ctx.now())
      const [start, limit] = [dayStart(input.from), dayStart(addDays(input.to, 1))]
      const end = limit < now ? limit : now
      const [equipment, stops, orders] = await Promise.all([
        t.equipmentList.find({ ...(input.teamId ? { team_id: input.teamId } : {}), ...(input.typeId ? { type_id: input.typeId } : {}) }, { orderBy: [['code', 'asc']] }),
        t.downtimes.find(),
        t.workOrders.find(),
      ])
      const day = (iso: string | null) => (iso ? localDate(new Date(iso)) : null)
      return equipment
        .flatMap((e) => {
          const own = orders.filter((w) => w.equipment_id === e.id && w.status !== 'cancelled')
          const finished = own.filter((w) => w.actual_end && w.actual_end >= start && w.actual_end < limit)
          // Hedefi gelmemiş iş, uyum oranını düşürmez.
          const planned = own.filter((w) => w.plan_id && w.due_on && w.due_on >= input.from && w.due_on <= input.to && (w.actual_end || w.due_on < today))
          // Dönem içinde devreye alınan ekipman yalnızca o günden sonrası için ölçülür.
          const since = e.commissioned_on && dayStart(e.commissioned_on) > start ? dayStart(e.commissioned_on) : start
          const p = performance(
            stops.filter((s) => s.equipment_id === e.id).map((s) => ({ startedAt: s.started_at, endedAt: s.ended_at, kind: s.kind as 'breakdown' | 'maintenance' })),
            planned.map((w) => ({ dueOn: w.due_on!, doneOn: day(w.actual_end) })),
            since < end ? since : end,
            end
          )
          if (e.status === 'retired' && !finished.length && !p.failures && !p.breakdownMinutes) return []
          return [
            {
              equipmentId: e.id,
              code: e.code,
              name: e.name,
              ...p,
              laborCost: format(sum(finished.map((w) => w.labor_cost ?? '0'), VALUE), VALUE, true),
              partsCost: format(sum(finished.map((w) => w.parts_cost ?? '0'), VALUE), VALUE, true),
            },
          ]
        })
        .sort((a, b) => b.breakdownMinutes - a.breakdownMinutes || (a.code < b.code ? -1 : 1))
    },
  }
  return [run]
}
