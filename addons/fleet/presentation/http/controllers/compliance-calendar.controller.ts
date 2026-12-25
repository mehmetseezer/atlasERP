/** Filo · Yasal takip: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListCompliances, ListVehicles, ComplianceTypeOptions } from '../../../contracts/index.ts'
import { complianceMine, complianceViews } from './compliance.controller.ts'

const PREFIX = 'compliances'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListCompliances, {}), ctx.can('fleet.compliance.create')])
  const plates = new Map((await ctx.can('fleet.vehicle.read')) ? (await ctx.queries.ask(ListVehicles, {})).map((v) => [v.id, v.plate]) : [])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = complianceMine(ctx, all).filter((d) => !!d.validTo && d.validTo >= days[0]! && d.validTo <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}${ctx.query.mine === '1' ? '&mine=1' : ''}`
  return respond.view('fleet::compliances/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.validTo,
      title: plates.get(d.vehicleId) || d.number,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: ComplianceTypeOptions.find((o) => o.value === d.type)?.label ?? '',
    })),
    count: rows.filter((d) => d.validTo!.startsWith(month)).length,
    canCreate,
    views: complianceViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
