/**
 * Stok yönetimi · Raporlar: envanter (tarihe göre miktar ve değer), SKT raporu, sayım farkları,
 * stok yaşlandırma, ABC analizi, devir hızı ve ölü stok.
 */
import { __, amountText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetAbcReport,
  GetAgingReport,
  GetCountDifferences,
  GetDeadStockReport,
  GetExpiryReport,
  GetInventoryReport,
  GetTurnoverReport,
  ListWarehouses,
} from '../../../contracts/index.ts'
import { ownerNames } from '../owners.ts'

const ID = /^[0-9A-Za-z_-]{10,40}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const q = (ctx: HttpRequestContext, key: string, re: RegExp) => {
  const v = ctx.query[key]
  return typeof v === 'string' && re.test(v) ? v : ''
}
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

async function warehouseFilter(ctx: HttpRequestContext, route: string, selected: string, extra: Record<string, string> = {}) {
  const warehouses = await ctx.queries.ask(ListWarehouses, {})
  return [{ id: '', label: __('Tüm depolar') }, ...warehouses.map((w) => ({ id: w.id, label: w.code }))].map((f) => {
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
  const nameOf = await ownerNames(ctx, rows)
  return respond.view('stock::reports/expiry', {
    days,
    rows: rows.map((r) => ({ ...r, ownerName: nameOf(r.ownerId), day: trDate(r.expiryDate), badge: r.daysLeft < 0 ? { text: __('Tarihi geçti'), variant: 'danger' } : r.daysLeft <= 7 ? { text: __('{daysLeft} gün', { daysLeft: r.daysLeft }), variant: 'warning' } : { text: __('{daysLeft} gün', { daysLeft: r.daysLeft }), variant: 'neutral' } })),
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
  const nameOf = await ownerNames(ctx, rows)
  return respond.view('stock::reports/count-differences', {
    from,
    to,
    canValue,
    rows: rows.map((r) => ({ ...r, ownerName: nameOf(r.ownerId), day: trDate(r.countDate), sign: Number(r.difference) > 0 ? '+' + amountText(r.difference, { min: 0, max: 3 }) : amountText(r.difference, { min: 0, max: 3 }) })),
    links: { self: ctx.url('reports.count-differences'), count: (id: string) => ctx.url('counts.show', { id }) },
  })
}

const trOrNull = (iso: string | null) => (iso ? trDate(iso) : '—')

export async function aging(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const asOf = q(ctx, 'asOf', DATE)
  const report = await ctx.queries.ask(GetAgingReport, { ...(asOf ? { asOf } : {}), ...(warehouseId ? { warehouseId } : {}) })
  return respond.view('stock::reports/aging', {
    report,
    day: trDate(report.asOf),
    warehouseId,
    rows: report.rows.map((r) => ({ ...r, oldest: trOrNull(r.oldestDate) })),
    filters: await warehouseFilter(ctx, 'reports.aging', warehouseId, asOf ? { asOf } : {}),
    links: { self: ctx.url('reports.aging') },
  })
}

function periodView(ctx: HttpRequestContext) {
  const from = q(ctx, 'from', DATE)
  const to = q(ctx, 'to', DATE)
  return { from, to, input: { ...(from ? { from } : {}), ...(to ? { to } : {}) } }
}

export async function abc(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const p = periodView(ctx)
  const report = await ctx.queries.ask(GetAbcReport, { ...p.input, ...(warehouseId ? { warehouseId } : {}) })
  const VARIANT = { A: 'success', B: 'warning', C: 'neutral' } as const
  return respond.view('stock::reports/abc', {
    report,
    warehouseId,
    range: `${trDate(report.from)} – ${trDate(report.to)}`,
    rows: report.rows.map((r) => ({ ...r, variant: VARIANT[r.class] })),
    filters: await warehouseFilter(ctx, 'reports.abc', warehouseId, p.input),
    links: { self: ctx.url('reports.abc') },
  })
}

export async function turnover(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const p = periodView(ctx)
  const report = await ctx.queries.ask(GetTurnoverReport, { ...p.input, ...(warehouseId ? { warehouseId } : {}) })
  return respond.view('stock::reports/turnover', {
    report,
    warehouseId,
    range: `${trDate(report.from)} – ${trDate(report.to)}`,
    filters: await warehouseFilter(ctx, 'reports.turnover', warehouseId, p.input),
    links: { self: ctx.url('reports.turnover') },
  })
}

export async function deadStock(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouseId = q(ctx, 'warehouseId', ID)
  const idleDays = Number(q(ctx, 'idleDays', /^\d{1,4}$/) || 180)
  const report = await ctx.queries.ask(GetDeadStockReport, { idleDays: Math.max(1, idleDays), ...(warehouseId ? { warehouseId } : {}) })
  return respond.view('stock::reports/dead-stock', {
    report,
    warehouseId,
    rows: report.rows.map((r) => ({ ...r, last: trOrNull(r.lastConsumedOn) })),
    filters: await warehouseFilter(ctx, 'reports.dead-stock', warehouseId, { idleDays: String(report.idleDays) }),
    links: { self: ctx.url('reports.dead-stock') },
  })
}
