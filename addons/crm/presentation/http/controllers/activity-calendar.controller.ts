/** Müşteri ilişkileri · Aktiviteler: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListActivities, ActivityMachine, ActivityKindOptions } from '../../../contracts/index.ts'
import { activityMine, activityViews } from './activity.controller.ts'

const PREFIX = 'activities'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListActivities, {}), ctx.can('crm.activity.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = activityMine(ctx, all).filter((d) => !!d.dueOn && d.dueOn >= days[0]! && d.dueOn <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('crm::activities/calendar', {
    month,
    days,
    today,
    items: [...rows].sort((a, b) => (a.dueTime || '99').localeCompare(b.dueTime || '99')).map((d) => ({
      date: d.dueOn,
      title: [d.dueTime, d.subject].filter(Boolean).join(' '),
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: ActivityKindOptions.find((o) => o.value === d.kind)?.label ?? '',
      // İlk durumdan çıkan kayıt soluk görünür.
      done: d.status !== ActivityMachine.initial,
    })),
    count: rows.filter((d) => d.dueOn!.startsWith(month)).length,
    canCreate,
    views: activityViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
