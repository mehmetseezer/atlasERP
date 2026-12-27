/** Stok yönetimi · Depo çalışma alanı. Sevk/kabul kutucukları transfer dilimiyle gelir. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetExpiryReport, ListCounts, ListLocations, ListReorderRules, ListReplenishment, ListTransfers, ListWarehouses } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('stock.move.read')) {
    const [warehouses, locations] = await Promise.all([
      ctx.queries.ask(ListWarehouses, { activeOnly: true }),
      ctx.queries.ask(ListLocations, { usages: ['internal', 'quarantine'] }),
    ])
    tiles.push({ title: __('Etkin depolar'), value: String(warehouses.length), icon: 'ti ti-building-warehouse', href: ctx.url('warehouses.index') })
    tiles.push({ title: __('İç lokasyonlar'), value: String(locations.length), icon: 'ti ti-map-pin', href: ctx.url('locations.index') })
    links.push(
      { label: __('Depolar'), href: ctx.url('warehouses.index') },
      { label: __('Lokasyonlar'), href: ctx.url('locations.index') },
      { label: __('Stok ayarları'), href: ctx.url('settings.show') }
    )
  }
  if (await ctx.can('stock.transfer.read')) {
    const today = localDate(new Date())
    const open = (await ctx.queries.ask(ListTransfers, {})).filter((t) => t.status === 'ready' || t.status === 'waiting' || t.status === 'draft')
    const count = (f: (t: (typeof open)[number]) => boolean) => String(open.filter(f).length)
    tiles.unshift(
      { title: __('Bugün sevk edilecek'), value: count((t) => t.type === 'delivery' && t.status === 'ready' && t.scheduledDate <= today), icon: 'ti ti-truck-delivery', href: `${ctx.url('deliveries.index')}?status=ready` },
      { title: __('Bekleyen mal kabul'), value: count((t) => (t.type === 'receipt' || t.type === 'return_in') && t.status !== 'draft'), icon: 'ti ti-inbox', href: `${ctx.url('receipts.index')}?status=ready` },
      { title: __('Stok bekleyen sevk'), value: count((t) => t.status === 'waiting'), icon: 'ti ti-alert-triangle', href: `${ctx.url('deliveries.index')}?status=waiting` },
      { title: __('Geciken transfer'), value: count((t) => t.scheduledDate < today), icon: 'ti ti-clock', href: ctx.url('internal.index') }
    )
    links.unshift({ label: __('Depo işleri'), href: ctx.url('work.index') }, { label: __('Mal kabuller'), href: ctx.url('receipts.index') }, { label: __('Sevkiyatlar'), href: ctx.url('deliveries.index') })
  }
  if (await ctx.can('stock.move.read')) {
    const lots = await ctx.queries.ask(GetExpiryReport, { withinDays: 30 })
    tiles.push({ title: __('SKT yaklaşan lot (30 gün)'), value: String(lots.length), icon: 'ti ti-calendar-event', href: ctx.url('reports.expiry') })
  }
  if (await ctx.can('stock.count.read')) {
    const running = (await ctx.queries.ask(ListCounts, {})).filter((c) => c.status === 'in_progress' || c.status === 'review')
    tiles.push({ title: __('Süren sayım'), value: String(running.length), icon: 'ti ti-clipboard-check', href: ctx.url('counts.index') })
  }
  if (await ctx.can('stock.reorder-rule.read')) {
    const needed = (await ctx.queries.ask(ListReplenishment, {})).filter((r) => Number(r.suggested) > 0).length
    tiles.push({ title: __('İkmal ihtiyacı'), value: String(needed), icon: 'ti ti-shopping-cart', href: ctx.url('replenishment.index') })
    const href = ctx.url('reorder-rules.index')
    const count = (await ctx.queries.ask(ListReorderRules, {})).length
    tiles.push({ title: __('Yeniden sipariş kuralları'), value: String(count), icon: 'ti ti-refresh', href })
    links.push({ label: __('Yeniden sipariş kuralları'), href })
  }
  // atlas:tiles
  return respond.view('stock::workspace', {
    charts: (await ctx.can('stock.valuation.read')) ? [{ title: __('Stok değeri, ürün bazında'), type: 'treemap', table: { src: ctx.url('reports.inventory'), label: __('Ürün'), values: [__('Değer')] } }, { title: __('Stok değeri, depo bazında'), type: 'donut', table: { src: ctx.url('reports.inventory'), label: __('Depo'), values: [__('Değer')] } }, { title: __('Ürün bazında tüketim'), type: 'pareto', table: { src: ctx.url('reports.abc'), nth: 1, label: __('Ürün'), values: [__('Tüketim değeri')] } }] : [],
    tiles,
    sideLinks: links.length ? [{ title: __('Kurulum'), links }] : [],
  })
}
