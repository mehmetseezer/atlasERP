/** Bakım · Bakım iş emirleri: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListWorkOrders, WorkOrderMachine, WorkOrderTypeOptions } from '../../../contracts/index.ts'
import { workOrderMine, workOrderViews } from './work-order.controller.ts'

const PREFIX = 'work-orders'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListWorkOrders, {}), ctx.can('maintenance.work-order.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = workOrderMine(ctx, all).filter((d) => !!d.plannedStart && d.plannedStart >= days[0]! && d.plannedStart <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('maintenance::work-orders/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.plannedStart,
      title: d.subject,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: WorkOrderTypeOptions.find((o) => o.value === d.type)?.label ?? '',
      // İlk durumdan çıkan kayıt soluk görünür.
      done: d.status !== WorkOrderMachine.initial,
    })),
    count: rows.filter((d) => d.plannedStart!.startsWith(month)).length,
    canCreate,
    views: workOrderViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
