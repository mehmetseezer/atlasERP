/** Stok yönetimi · Raporlar: envanter (tarihe göre miktar ve değer), SKT raporu, sayım farkları. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetCountDifferences, GetExpiryReport, GetInventoryReport, ListWarehouses } from '../../../contracts/index.ts'

const ID = /^[0-9A-Za-z_-]{10,40}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const q = (ctx: HttpRequestContext, key: string, re: RegExp) => {
  const v = ctx.query[key]
  return typeof v === 'string' && re.test(v) ? v : ''
}
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

async function warehouseFilter(ctx: HttpRequestContext, route: string, selected: string, extra: Record<string, string> = {}) {
  const warehouses = await ctx.queries.ask(ListWarehouses, {})
  return [{ id: '', label: 'Tüm depolar' }, ...warehouses.map((w) => ({ id: w.id, label: w.code }))].map((f) => {
    const params = new URLSearchParams({ ...extra, ...(f.id ? { warehouseId: f.id } : {}) })
    return { ...f, href: `${ctx.url(route)}${params.size ? `?${params}` : ''}`, active: f.id === selected }
  })
}

export async function inventory(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const asOf = q(ctx, 'asOf', DATE)
  const report = await ctx.queries.ask(GetInventoryReport, { ...(asOf ? { asOf } : {}), ...(warehouseId ? { warehouseId } : {}) })
  return respond.view('stock::reports/inventory', {
    report,
    day: trDate(report.asOf),
    warehouseId,
    filters: await warehouseFilter(ctx, 'reports.inventory', warehouseId, asOf ? { asOf } : {}),
    links: { self: ctx.url('reports.inventory') },
  })
}

export async function expiry(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const days = Number(q(ctx, 'withinDays', /^\d{1,4}$/) || 30)
  const rows = await ctx.queries.ask(GetExpiryReport, { withinDays: days, ...(warehouseId ? { warehouseId } : {}) })
  return respond.view('stock::reports/expiry', {
    days,
    rows: rows.map((r) => ({ ...r, day: trDate(r.expiryDate), badge: r.daysLeft < 0 ? { text: 'Tarihi geçti', variant: 'danger' } : r.daysLeft <= 7 ? { text: `${r.daysLeft} gün`, variant: 'warning' } : { text: `${r.daysLeft} gün`, variant: 'neutral' } })),
    filters: await warehouseFilter(ctx, 'reports.expiry', warehouseId, { withinDays: String(days) }),
  })
}

export async function countDifferences(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = q(ctx, 'from', DATE)
  const to = q(ctx, 'to', DATE)
  const [rows, canValue] = await Promise.all([
    ctx.queries.ask(GetCountDifferences, { ...(from ? { from } : {}), ...(to ? { to } : {}) }),
    ctx.can('stock.valuation.read'),
  ])
  return respond.view('stock::reports/count-differences', {
    from,
    to,
    canValue,
    rows: rows.map((r) => ({ ...r, day: trDate(r.countDate), sign: Number(r.difference) > 0 ? '+' + r.difference : r.difference })),
    links: { self: ctx.url('reports.count-differences'), count: (id: string) => ctx.url('counts.show', { id }) },
  })
}
