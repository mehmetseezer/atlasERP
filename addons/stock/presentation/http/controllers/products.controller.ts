/** Stok yönetimi · Stok · Stok durumu (ürün bazında) ve stok kartı: depolar, bekleyen çıkışlar, gelecek mal, ekstre (ADR-0079). */
import { __, translated } from '@atlas/kernel'
import { gridPage, localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetStockCard, ListStockSummary, ListWarehouses, type StockState } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { partnerNames } from '../owners.ts'
import { dmy } from '../signals.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Ekstrede varsayılan dönem */
const DAYS = 90
const STATE: Record<StockState, { text: string; variant: string }> = translated({
  ok: { text: 'Yeterli', variant: 'success' },
  low: { text: 'En azın altında', variant: 'warning' },
  out: { text: 'Kullanılabilir yok', variant: 'danger' },
  negative: { text: 'Eksi stok', variant: 'danger' },
})
const FILTERS = translated({ '': 'Tümü', low: 'En azın altında', out: 'Kullanılabilir yok' } as const)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouses = await ctx.queries.ask(ListWarehouses, {})
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
  const state = ctx.query.state === 'low' || ctx.query.state === 'out' ? ctx.query.state : ''
  const all = await ctx.queries.ask(ListStockSummary, warehouseId ? { warehouseId } : {})
  const rows = all.filter((r) => !state || r.state === state || (state === 'out' && r.state === 'negative'))
  const href = (s: string, w: string) => {
    const q = new URLSearchParams({ ...(s ? { state: s } : {}), ...(w ? { warehouseId: w } : {}) }).toString()
    return `${ctx.url('products.index')}${q ? `?${q}` : ''}`
  }
  return respond.view('stock::products/index', {
    ...gridPage(
      ctx.query,
      rows.map((r) => ({ ...r, badge: STATE[r.state], href: ctx.url('products.show', { id: r.variantId }) })),
      [
        { value: 'variantCode', label: __('Ürün kodu') },
        { value: 'variantName', label: __('Ürün') },
      ]
    ),
    states: Object.entries(FILTERS).map(([id, label]) => ({ label, href: href(id, warehouseId), active: id === state })),
    warehouses: [{ id: '', name: __('Tüm depolar') }, ...warehouses].map((w) => ({ label: w.name, href: href(state, w.id), active: w.id === warehouseId })),
  })
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const today = localDate(new Date())
  const date = (v: unknown, fallback: string) => (DATE.test(str(v)) ? str(v) : fallback)
  const to = date(ctx.query.to, today)
  const wanted = date(ctx.query.from, localDate(new Date(Date.parse(to) - DAYS * 86_400_000)))
  const from = wanted > to ? to : wanted
  const warehouses = await ctx.queries.ask(ListWarehouses, {})
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
  const card = await ctx.queries.ask(GetStockCard, { variantId: ctx.params.id!, from, to, ...(warehouseId ? { warehouseId } : {}) })
  const [nameOf, canAdjust, canMove, opensTransfer] = await Promise.all([partnerNames(ctx, card.demands.map((d) => d.partnerId)), ctx.can('stock.adjustment.create'), ctx.can('stock.transfer.create'), ctx.can('stock.transfer.read')])
  const warehouse = new Map(warehouses.map((w) => [w.id, w.name]))
  const link = (id: string | null) => (id && opensTransfer ? ctx.url('transfers.show', { id }) : '')
  return respond.view('stock::products/show', {
    card,
    badge: STATE[card.total.state],
    warehouses: card.warehouses.map((w) => ({ ...w, badge: STATE[w.state], href: `${ctx.url('products.show', { id: card.variantId })}?warehouseId=${w.warehouseId}#ledger` })),
    demands: card.demands.map((d) => ({ ...d, partner: nameOf(d.partnerId), warehouse: warehouse.get(d.warehouseId) ?? '', day: dmy(d.date), late: d.date < today, covered: Number(d.reserved) >= Number(d.qty), href: link(d.transferId) })),
    supplies: card.supplies.map((s) => ({ ...s, warehouse: warehouse.get(s.warehouseId) ?? '', day: s.date ? dmy(s.date) : __('belirsiz'), late: !!s.date && s.date < today, href: link(s.transferId) })),
    ledger: card.ledger.rows.map((r) => ({ ...r, day: dmy(r.date), href: link(r.transferId) })),
    filter: { from, to, warehouseId },
    warehouseOptions: [{ value: '', label: __('Tüm depolar') }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))],
    links: {
      index: ctx.url('products.index'),
      self: ctx.url('products.show', { id: card.variantId }),
      moves: `${ctx.url('moves.index')}?variantId=${card.variantId}`,
      adjust: canAdjust ? ctx.url('adjustments.new') : '',
      transfer: canMove ? `${ctx.url('internal.new')}?variantId=${card.variantId}` : '',
    },
  })
}
