/** Stok yönetimi · Değerleme: stok değerleme kayıtları ve maliyet kapanışı. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CloseCostPeriod, ListCostClosings, ListValuations, type AccountRole } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const ROLE_LABEL: Record<AccountRole, string> = translated({ inventory: 'Stok', cogs: 'Satılan malın maliyeti', variance: 'Fark', scrap: 'Fire', production: 'Üretim' })
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const q = (ctx: HttpRequestContext, key: string, re: RegExp) => {
  const v = ctx.query[key]
  return typeof v === 'string' && re.test(v) ? v : ''
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = q(ctx, 'from', DATE)
  const to = q(ctx, 'to', DATE)
  const role = q(ctx, 'role', /^(inventory|cogs|variance|scrap)$/) as AccountRole | ''
  const data = await ctx.queries.ask(ListValuations, { ...(from ? { from } : {}), ...(to ? { to } : {}), ...(role ? { accountRole: role } : {}) })
  const href = (r: string) => {
    const p = new URLSearchParams({ from: data.from, to: data.to, ...(r ? { role: r } : {}) })
    return `${ctx.url('valuations.index')}?${p}`
  }
  return respond.view('stock::valuation/index', {
    data,
    role,
    range: `${trDate(data.from)} – ${trDate(data.to)}`,
    rows: data.rows.map((r) => ({ ...r, day: trDate(r.date), roleLabel: ROLE_LABEL[r.accountRole], href: r.transferId ? ctx.url('transfers.show', { id: r.transferId }) : null })),
    totals: data.totals.map((t) => ({ ...t, label: ROLE_LABEL[t.accountRole] })),
    filters: [{ text: __('Tümü'), href: href(''), variant: role ? undefined : 'primary' }].concat(
      (Object.keys(ROLE_LABEL) as AccountRole[]).map((r) => ({ text: ROLE_LABEL[r], href: href(r), variant: role === r ? 'primary' : undefined }))
    ),
    links: { self: ctx.url('valuations.index') },
  })
}

async function closingsPage(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string; period?: string } = {}) {
  const [rows, canClose] = await Promise.all([ctx.queries.ask(ListCostClosings, {}), ctx.can('stock.valuation.close')])
  const now = new Date()
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  return respond.view(
    'stock::valuation/closings',
    {
      ...extra,
      canClose,
      period: extra.period ?? last,
      rows: rows.map((r) => ({ ...r, end: trDate(r.periodEnd), closed: trDate(r.closedAt.slice(0, 10)), split: r.warehouses.map((w) => `${w.warehouseCode}: ${w.value}`).join(' · ') })),
      links: { action: ctx.url('cost-closings.store') },
    },
    extra.failure ? 422 : 200
  )
}

export const closings = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  closingsPage(ctx, typeof ctx.query.closed === 'string' && /^\d{4}-\d{2}$/.test(ctx.query.closed) ? { saved: __('{closed} maliyet kapanışı yapıldı.', { closed: ctx.query.closed }) } : {})

export async function close(ctx: HttpRequestContext): Promise<HttpResponse> {
  const period = str(ctx.body.period)
  try {
    await ctx.commands.dispatch(CloseCostPeriod, { period })
    return respond.redirect(`${ctx.url('cost-closings.index')}?closed=${period}`)
  } catch (error) {
    return closingsPage(ctx, { failure: formFailure(error), period })
  }
}
