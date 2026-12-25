/** İnsan kaynakları · İzin talepleri: takvim ekranı (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListEmployees, ListLeaveRequests, LeaveRequestMachine } from '../../../contracts/index.ts'
import { leaveRequestMine, leaveRequestViews } from './leave-request.controller.ts'

const PREFIX = 'leave-requests'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

const CLOSED: readonly string[] = ['rejected', 'cancelled']

/** Personeli görme izni olmayan kullanıcıda ad yerine talep numarası yazar. */
async function employeeNames(ctx: HttpRequestContext): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await ctx.queries.ask(ListEmployees, {})).map((e) => [e.id, e.name]))
  } catch (error) {
    if (error instanceof AuthorizationError) return new Map()
    throw error
  }
}

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, employees, canCreate] = await Promise.all([ctx.queries.ask(ListLeaveRequests, {}), employeeNames(ctx), ctx.can('hr.leave-request.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = leaveRequestMine(ctx, all).filter((d) => !CLOSED.includes(d.status) && d.endDate >= days[0]! && d.startDate <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('hr::leave-requests/calendar', {
    month,
    days,
    today,
    // İzin, sürdüğü her günde görünür; onaylanmamış olanın durumu yanında yazar.
    items: rows.flatMap((d) =>
      days
        .filter((date) => date >= d.startDate && date <= d.endDate)
        .map((date) => ({
          date,
          title: employees.get(d.employeeId) ?? d.number,
          href: ctx.url(`${PREFIX}.show`, { id: d.id }),
          ...(d.status === 'approved' ? {} : { tag: LeaveRequestMachine.states.find((s) => s.id === d.status)?.label }),
        }))
    ),
    count: rows.filter((d) => d.startDate.slice(0, 7) <= month && d.endDate.slice(0, 7) >= month).length,
    canCreate,
    views: leaveRequestViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
