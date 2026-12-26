/** Stok yönetimi · Depo çalışma alanı: sevk, kabul, geciken transfer, ikmal ihtiyacı ve SKT listeleri. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { GetExpiryReport, ListCounts, ListReplenishment, ListTransfers, type TransferSummaryDto } from '../../../contracts/index.ts'
// atlas:imports


const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const qty = (value: string) => Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 4 })
const LINKS = [
  ['stock.transfer.read', 'work.index', 'Depo işleri'],
  ['stock.transfer.read', 'receipts.index', 'Mal kabuller'],
  ['stock.transfer.read', 'deliveries.index', 'Sevkiyatlar'],
  ['stock.move.read', 'warehouses.index', 'Depolar'],
  ['stock.move.read', 'locations.index', 'Lokasyonlar'],
  ['stock.reorder-rule.read', 'reorder-rules.index', 'Yeniden sipariş kuralları'],
  ['stock.move.read', 'settings.show', 'Stok ayarları'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const allowed = await Promise.all(LINKS.map(([permission]) => ctx.can(permission)))
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  if (await ctx.can('stock.transfer.read')) {
    const today = localDate(new Date())
    const open = (await ctx.queries.ask(ListTransfers, {}))
      .filter((t) => t.status === 'ready' || t.status === 'waiting' || t.status === 'draft')
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    const ship = open.filter((t) => t.type === 'delivery' && t.status === 'ready' && t.scheduledDate <= today)
    const receive = open.filter((t) => (t.type === 'receipt' || t.type === 'return_in') && t.status !== 'draft')
    const waiting = open.filter((t) => t.status === 'waiting')
    const late = open.filter((t) => t.scheduledDate < today)
    const row = (t: TransferSummaryDto) => ({
      href: ctx.url('transfers.show', { id: t.id }),
      cells: [
        t.number,
        t.sourceNo,
        t.fromLocationPath,
        t.toLocationPath,
        t.scheduledDate < today ? { text: `${dmy(t.scheduledDate)} gecikti`, badge: 'danger' } : dmy(t.scheduledDate),
        String(t.lineCount),
      ],
    })
    const heads = ['Transfer', 'Kaynak belge', 'Nereden', 'Nereye', 'Planlanan tarih', '#Satır']
    const add = (id: string, title: string, label: string, icon: string, items: typeof open, more: string, empty: string, alert = false) => {
      tiles.push({ title, value: String(items.length), icon, href: `#${id}`, alert: alert && items.length > 0 })
      lists.push(workspaceList(id, label, heads, items, row, { more, empty }))
    }
    add('ship', 'Bugün sevk edilecek', 'Bugün sevk edilecek', 'ti ti-truck-delivery', ship, `${ctx.url('deliveries.index')}?status=ready`, 'Bugün sevk edilecek transfer yok.')
    add('receive', 'Bekleyen mal kabul', 'Bekleyen mal kabul', 'ti ti-inbox', receive, `${ctx.url('receipts.index')}?status=ready`, 'Bekleyen mal kabul yok.')
    add('waiting', 'Stok bekleyen sevk', 'Stok bekleyen', 'ti ti-alert-triangle', waiting, `${ctx.url('deliveries.index')}?status=waiting`, 'Stok bekleyen transfer yok.')
    add('late', 'Geciken transfer', 'Geciken transferler', 'ti ti-clock', late, ctx.url('work.index'), 'Geciken transfer yok.', true)
  }
  if (await ctx.can('stock.reorder-rule.read')) {
    const needed = (await ctx.queries.ask(ListReplenishment, {})).filter((r) => Number(r.suggested) > 0)
    tiles.push({ title: 'İkmal ihtiyacı', value: String(needed.length), icon: 'ti ti-shopping-cart', href: '#replenish' })
    lists.push(
      workspaceList(
        'replenish',
        'İkmal ihtiyacı',
        ['Ürün', 'Ad', 'Depo', '#Eldeki', '#Öngörülen', '#Önerilen'],
        needed,
        (r) => ({ href: ctx.url('replenishment.index'), cells: [r.variantCode, r.variantName, r.warehouseCode, qty(r.onHand), qty(r.projected), `${qty(r.suggested)} ${r.uomCode}`] }),
        { more: ctx.url('replenishment.index'), empty: 'En az stok miktarının altına düşen ürün yok.' }
      )
    )
  }
  if (await ctx.can('stock.move.read')) {
    const lots = await ctx.queries.ask(GetExpiryReport, { withinDays: 30 })
    tiles.push({ title: 'SKT yaklaşan lot (30 gün)', value: String(lots.length), icon: 'ti ti-calendar-event', href: '#expiry' })
    lists.push(
      workspaceList(
        'expiry',
        'SKT yaklaşan lotlar',
        ['Lot', 'Ürün', 'Lokasyon', 'Son kullanma', '#Miktar'],
        lots,
        (l) => ({ href: ctx.url('reports.expiry'), cells: [l.lotCode, `${l.variantCode} · ${l.variantName}`, l.locationPath, l.daysLeft < 0 ? { text: `${dmy(l.expiryDate)} geçti`, badge: 'danger' } : dmy(l.expiryDate), qty(l.qty)] }),
        { more: ctx.url('reports.expiry'), empty: '30 gün içinde son kullanma tarihi gelen lot yok.' }
      )
    )
  }
  if (await ctx.can('stock.count.read')) {
    const running = (await ctx.queries.ask(ListCounts, {})).filter((c) => c.status === 'in_progress' || c.status === 'review')
    lists.push(
      workspaceList(
        'counts',
        'Süren sayımlar',
        ['Sayım', 'Lokasyon', 'Tarih', '#Sayılan / satır'],
        running,
        (c) => ({ href: ctx.url('counts.show', { id: c.id }), cells: [c.number, c.locationPath, dmy(c.countDate), `${c.countedCount} / ${c.lineCount}`] }),
        { more: ctx.url('counts.index'), empty: 'Süren sayım yok.' }
      )
    )
  }
  // atlas:tiles
  return respond.view('stock::workspace', {
    workspace: {
      title: 'Depo çalışma alanı',
      groups: [
        {
          caption: 'Kayıt',
          items: (await ctx.can('stock.transfer.create'))
            ? [
                { text: 'Yeni mal kabul', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('receipts.new') },
                { text: 'Yeni sevkiyat', icon: 'ti ti-truck-delivery', href: ctx.url('deliveries.new') },
              ]
            : [],
        },
      ],
      tiles,
      lists,
      charts: (await ctx.can('stock.valuation.read')) ? [{ title: 'Stok değeri, ürün bazında', type: 'treemap', table: { src: ctx.url('reports.inventory'), label: 'Ürün', values: ['Değer'] } }, { title: 'Stok değeri, depo bazında', type: 'donut', table: { src: ctx.url('reports.inventory'), label: 'Depo', values: ['Değer'] } }, { title: 'Ürün bazında tüketim', type: 'pareto', table: { src: ctx.url('reports.abc'), nth: 1, label: 'Ürün', values: ['Tüketim değeri'] } }] : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
