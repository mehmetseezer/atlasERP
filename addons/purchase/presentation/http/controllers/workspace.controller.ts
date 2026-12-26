/** Satın alma · Çalışma alanı (Modül Kitapçığı 15.7): özet kutucukları ve kısayollar. */
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListAgreements,
  ListMatchExceptions,
  ListPurchaseOrders,
  ListPurchaseRequisitions,
  ListReorderSuggestions,
  ListSupplierPrices,
} from '../../../contracts/index.ts'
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
  const today = localDate(new Date())
  if (await ctx.can('purchase.requisition.read')) {
    const href = ctx.url('requisitions.index')
    if (await ctx.can('purchase.requisition.approve')) {
      const awaiting = await ctx.queries.ask(ListPurchaseRequisitions, { awaitingDecision: true })
      tiles.push({
        title: 'Onayımı bekleyen talepler',
        value: String(awaiting.length),
        icon: 'ti ti-clipboard-check',
        href: `${href}?status=awaiting`,
      })
    }
    if (await ctx.can('purchase.order.create')) {
      const toOrder = await ctx.queries.ask(ListPurchaseRequisitions, { toOrder: true })
      tiles.push({
        title: 'Siparişe aktarılacak talepler',
        value: String(toOrder.length),
        icon: 'ti ti-file-description',
        href: `${href}?status=to-order`,
      })
    }
    const suggestions = await ctx.queries.ask(ListReorderSuggestions, { status: 'open' })
    tiles.push({
      title: 'İkmal önerileri',
      value: String(suggestions.length),
      icon: 'ti ti-truck-delivery',
      href: ctx.url('reorder.index'),
    })
    links.push({ label: 'Satın alma talepleri', href })
  }
  if (await ctx.can('purchase.agreement.read')) {
    const href = ctx.url('agreements.index')
    // Bitişine 30 gün veya daha az kalan etkin sözleşmeler (Modül Kitapçığı 15.7 çalışma alanı).
    const expiring = (await ctx.queries.ask(ListAgreements, { status: 'active' })).filter(
      (a) => a.daysLeft !== null && a.daysLeft <= 30
    )
    tiles.push({
      title: 'Süresi dolacak sözleşmeler',
      value: String(expiring.length),
      icon: 'ti ti-calendar',
      href: `${href}?status=active`,
    })
    links.push({ label: 'Çerçeve sözleşmeler', href })
  }
  if (await ctx.can('purchase.order.read')) {
    const orders = await ctx.queries.ask(ListPurchaseOrders, {})
    const href = ctx.url('orders.index')
    const late = orders.filter(
      (o) => o.status === 'confirmed' && o.receiptStatus !== 'full' && o.expectedDate && o.expectedDate < today
    )
    tiles.push(
      {
        title: 'Taslak siparişler',
        value: String(orders.filter((o) => o.status === 'draft').length),
        icon: 'ti ti-file-description',
        href: `${href}?status=draft`,
      },
      {
        title: 'Onay bekleyen',
        value: String(orders.filter((o) => o.status === 'pending_approval').length),
        icon: 'ti ti-hourglass',
        href: `${href}?status=pending_approval`,
      },
      {
        title: 'Açık siparişler',
        value: String(orders.filter((o) => o.status === 'confirmed').length),
        icon: 'ti ti-shopping-cart',
        href: `${href}?status=confirmed`,
      },
      {
        title: 'Geciken teslimatlar',
        value: String(late.length),
        icon: 'ti ti-truck-delivery',
        href: `${href}?status=confirmed`,
      }
    )
    links.push({ label: 'Satın alma siparişleri', href })
    const exceptions = await ctx.queries.ask(ListMatchExceptions, { status: 'open' })
    tiles.push({
      title: 'Eşleştirme farkları',
      value: String(exceptions.length),
      icon: 'ti ti-clipboard-check',
      href: ctx.url('match.index'),
    })
  }
  if (await ctx.can('purchase.report.read'))
    links.push({ label: 'Satın alma raporları', href: ctx.url('reports.index') })
  if (await ctx.can('purchase.supplier-score.read'))
    links.push({ label: 'Tedarikçi değerlendirme', href: ctx.url('scores.index') })
  if (await ctx.can('purchase.supplier-price.read')) {
    const href = ctx.url('supplier-prices.index')
    const count = (await ctx.queries.ask(ListSupplierPrices, {})).length
    tiles.push({ title: 'Tedarikçi fiyatları', value: String(count), icon: 'ti ti-tag', href })
    links.push({ label: 'Tedarikçi fiyatları', href })
  }
  // atlas:tiles
  return respond.view('purchase::workspace', {
    charts: (await ctx.can('purchase.report.read')) ? [{ title: 'Alım tutarı, tedarikçi bazında', type: 'pareto', table: { src: ctx.url('reports.index'), label: 'Tedarikçi', values: ['Tutar (TL, KDV dahil)'] } }] : [],
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
