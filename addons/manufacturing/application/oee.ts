/** Ekipman etkinliği (OEE): iş merkezinin takvimi ve duruşları ile dönemde biten operasyonlardan hesaplanır (ADR-0050). */
import { ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { RunOee, type OeeInput, type OeeReport, type OeeRow, type WorkcenterStatus } from '../contracts/index.ts'
import { MINUTES, QTY, format, parse } from '../domain/decimal.ts'
import { oee, plannedTime, type StopKind } from '../domain/oee.ts'
import type { WorkWeek } from '../domain/schedule.ts'
import type { ProductionDeps } from './ports.ts'
import { planOf } from './production.ts'
import type { WorkcenterRow } from './rows.ts'
import type { ManufacturingTables } from './tables.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 366

const isStop = (status: string): status is StopKind => status === 'down' || status === 'maintenance'

/** Durum değişince süren duruş kapanır, yeni durum duruşsa yenisi açılır. */
export async function trackDowntime(t: ManufacturingTables, ctx: HandlerContext, center: WorkcenterRow, to: WorkcenterStatus): Promise<void> {
  const now = ctx.now().toISOString()
  await t.downtimes.update({ workcenter_id: center.id, ended_at: null }, { ended_at: now })
  if (isStop(to)) await t.downtimes.insert({ id: ctx.newId(), company_id: center.company_id, workcenter_id: center.id, kind: to, reason: to === 'down' ? center.down_reason : '', started_at: now, ended_at: null })
}

const dayStart = (date: string) => new Date(`${date}T00:00:00+03:00`).toISOString()
const dayAfter = (date: string) => new Date(Date.parse(dayStart(date)) + 86_400_000).toISOString()

export function oeeQueryHandlers(deps: ProductionDeps) {
  const { t } = deps
  const report: QueryHandlerRegistration<OeeInput, OeeReport> = {
    query: RunOee,
    access: { permission: 'manufacturing.workcenter.report' },
    validate(input) {
      const r = new InputReader(input)
      const [from, to] = (['from', 'to'] as const).map((name) => r.text(name, { required: true, pattern: DATE }) ?? '')
      const workcenterId = r.text('workcenterId', { pattern: ID })
      r.done()
      if (from! > to!) throw new ValidationError(__('Başlangıç bitişten sonra olamaz.'), [])
      if ((Date.parse(to!) - Date.parse(from!)) / 86_400_000 >= MAX_DAYS) throw new ValidationError(__('Dönem en çok bir yıl olabilir.'), [])
      return { from: from!, to: to!, ...(workcenterId ? { workcenterId } : {}) }
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const today = localDate(ctx.now())
      const to = input.to < today ? input.to : today
      const calendar = await deps.calendar.holidays()
      const result = { from: input.from, to, holidaysKnown: calendar.known }
      if (input.from > to) return { ...result, rows: [] }
      const centers = (await t.workcenters.find(input.workcenterId ? { id: input.workcenterId } : {}, { orderBy: [['code', 'asc']] })).filter((c) => !c.supplier_id)
      if (!centers.length) return { ...result, rows: [] }
      const [start, end] = [dayStart(input.from), dayAfter(to)]
      const ids = centers.map((c) => c.id)
      const [stops, finished] = await Promise.all([
        t.downtimes.select({ where: { workcenter_id: { in: ids }, started_at: { before: end } } }),
        t.woOperations.select({ where: { workcenter_id: { in: ids }, finished_at: { from: start, before: end } } }),
      ])
      const rows = centers.flatMap((c): Array<OeeRow & { readonly rank: bigint | null }> => {
        const operations = finished.filter((o) => o.workcenter_id === c.id && !o.supplier_id)
        if (c.status === 'closed' && !operations.length) return []
        const opened = localDate(new Date(c.created_at))
        const time = plannedTime(
          { capacity: parse(c.capacity_hours, MINUTES) * 60n, week: c.work_week as WorkWeek },
          opened > input.from ? opened : input.from,
          to,
          calendar.days,
          stops.filter((s) => s.workcenter_id === c.id).map((s) => ({ kind: s.kind as StopKind, from: s.started_at, to: s.ended_at ?? now }))
        )
        const work = { standard: 0n, actual: 0n, good: 0n, scrap: 0n }
        for (const o of operations) {
          const [good, scrap] = [parse(o.qty_done, QTY), parse(o.qty_scrap, QTY)]
          work.standard += planOf(o, good + scrap)
          work.actual += parse(o.duration_minutes, MINUTES)
          work.good += good
          work.scrap += scrap
        }
        const rates = oee(time, work)
        const percent = (v: bigint | null) => (v === null ? null : format(v, 2))
        const minutes = (v: bigint) => format(v, MINUTES)
        return [
          {
            rank: rates.oee,
            workcenterId: c.id,
            code: c.code,
            name: c.name,
            operations: operations.length,
            plannedMinutes: minutes(time.capacity - time.maintenance),
            breakdownMinutes: minutes(time.breakdown),
            maintenanceMinutes: minutes(time.maintenance),
            standardMinutes: minutes(work.standard),
            actualMinutes: minutes(work.actual),
            good: format(work.good, QTY),
            scrap: format(work.scrap, QTY),
            availability: percent(rates.availability),
            performance: percent(rates.performance),
            quality: percent(rates.quality),
            oee: percent(rates.oee),
            utilization: percent(rates.utilization),
          },
        ]
      })
      rows.sort((a, b) => (a.rank === null ? (b.rank === null ? 0 : 1) : b.rank === null ? -1 : a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
      return { ...result, rows: rows.map(({ rank: _rank, ...row }) => row) }
    },
  }
  return [report]
}
