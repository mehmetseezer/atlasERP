/** İnsan kaynakları · İzin talepleri: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListLeaveRequests, LeaveRequestMachine } from '../../../contracts/index.ts'
import { leaveRequestMine, leaveRequestViews } from './leave-request.controller.ts'

const PREFIX = 'leave-requests'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListLeaveRequests, {}), ctx.can('hr.leave-request.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = leaveRequestMine(ctx, all).filter((d) => !!d.startDate && d.startDate >= days[0]! && d.startDate <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('hr::leave-requests/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.startDate,
      title: d.documentNo,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      // İlk durumdan çıkan kayıt soluk görünür.
      done: d.status !== LeaveRequestMachine.initial,
    })),
    count: rows.filter((d) => d.startDate!.startsWith(month)).length,
    canCreate,
    views: leaveRequestViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
