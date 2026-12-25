/** Proje · Görevler: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListTasks, TaskPriorityOptions } from '../../../contracts/index.ts'
import { taskMine, taskViews } from './task.controller.ts'

const PREFIX = 'tasks'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListTasks, {}), ctx.can('project.task.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = taskMine(ctx, all).filter((d) => !!d.plannedEnd && d.plannedEnd >= days[0]! && d.plannedEnd <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('project::tasks/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.plannedEnd,
      title: d.name,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: TaskPriorityOptions.find((o) => o.value === d.priority)?.label ?? '',
    })),
    count: rows.filter((d) => d.plannedEnd!.startsWith(month)).length,
    canCreate,
    views: taskViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
