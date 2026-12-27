/** Kapasite ve doluluk (Modül Kitapçığı project): kişi başına haftalık kapasite, açık görevlerin kalan süresi ve izin. */
import { Quantity, __ } from '@atlas/kernel'
import { InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetCapacity, type CapacityDto } from '../contracts/index.ts'
import { usedPercent } from '../domain/billing.ts'
import { weekLoads, type OpenWork } from '../domain/capacity.ts'
import { addDays, hours, hoursText, isDate, mondayOf, sumHours } from '../domain/time.ts'
import type { ProjectAppTables } from './rows.ts'
import { loadSettings } from './settings.ts'
import { isClosed } from './time.ts'

const WEEKS = 4
const UNIT = hours('0')

/** Tatil ve izin bilgisi hr'dan gelir; modül yoksa her hafta içi günü tam iş günüdür (infrastructure/adapters/hr.ts). */
export interface Calendar {
  work(from: string, to: string): Promise<ReadonlyMap<string, number>>
  absent(dates: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>
}

const text = (value: number) => hoursText(Quantity.of(value, UNIT.unit, UNIT.scale))

export function capacityQueryHandlers(t: ProjectAppTables, calendar: Calendar) {
  const capacity: QueryHandlerRegistration<{ date?: string }, CapacityDto> = {
    query: GetCapacity,
    access: { permission: 'project.capacity.read' },
    validate(input) {
      const r = new InputReader(input)
      const date = r.text('date', { max: 10 }) || undefined
      if (date && !isDate(date)) r.issues.push({ path: 'date', message: __('YYYY-AA-GG biçiminde tarih') })
      r.done()
      return date ? { date } : {}
    },
    async handle(input, ctx) {
      const today = localDate(ctx.now())
      const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(mondayOf(input.date ?? today), i * 7))
      const closed = new Set((await t.projects.find({})).filter(isClosed).map((p) => p.id))
      const doneStatuses = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
      const open = (await t.tasks.find({})).filter((x) => !closed.has(x.project_id) && !doneStatuses.has(x.status_id ?? ''))
      const spent = Map.groupBy(await t.timesheets.find({}), (r) => r.task_id ?? '')
      const works: OpenWork[] = open.flatMap((x) => {
        if (!x.assignee_id || !x.estimate_hours) return []
        const remaining = hours(x.estimate_hours).subtract(sumHours((spent.get(x.id) ?? []).map((r) => r.hours)))
        return [{ userId: x.assignee_id, remaining: Math.max(remaining.value, 0), start: x.planned_start, end: x.planned_end }]
      })
      const members = (await t.members.find({})).filter((m) => !closed.has(m.project_id)).map((m) => m.user_id)
      const users = [...new Set([...open.flatMap((x) => x.assignee_id ?? []), ...members])]
      const days = weeks.flatMap((week) => [0, 1, 2, 3, 4].map((i) => addDays(week, i)))
      const plan = {
        today,
        weeks,
        weekly: hours(String((await loadSettings(t.settings)).weeklyHours)).value,
        work: await calendar.work(weeks[0]!, days.at(-1)!),
        absent: await calendar.absent(days),
      }
      return {
        weeks,
        rows: users.map((userId) => ({
          userId,
          openTasks: open.filter((x) => x.assignee_id === userId).length,
          weeks: weekLoads(userId, works, plan).map((w, i) => ({
            from: weeks[i]!,
            capacity: text(w.capacity),
            load: text(w.load),
            percent: usedPercent(w.load, w.capacity),
            leaveDays: w.leaveDays,
          })),
        })),
        unassigned: open.filter((x) => !x.assignee_id).length,
        unestimated: open.filter((x) => x.assignee_id && !x.estimate_hours).length,
      }
    },
  }
  return [capacity]
}
