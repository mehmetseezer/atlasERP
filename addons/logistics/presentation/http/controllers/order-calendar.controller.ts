/** Nakliye · Taşıma işleri: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListOrders, OrderMachine, OrderLoadTypeOptions } from '../../../contracts/index.ts'
import { orderViews } from './order.controller.ts'

const PREFIX = 'orders'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListOrders, {}), ctx.can('logistics.order.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = all.filter((d) => !d.hasLegs && !!d.loadOn && d.loadOn >= days[0]! && d.loadOn <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}`
  return respond.view('logistics::orders/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.loadOn,
      title: d.cargo,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: OrderLoadTypeOptions.find((o) => o.value === d.loadType)?.label ?? '',
      // İlk durumdan çıkan kayıt soluk görünür.
      done: d.status !== OrderMachine.initial,
    })),
    count: rows.filter((d) => d.loadOn!.startsWith(month)).length,
    canCreate,
    views: orderViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
