/** Satın alma · Çalışma alanı (Modül Kitapçığı 15.7): özet kutucukları ve kısayollar. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListPurchaseOrders, ListSupplierPrices } from '../../../contracts/index.ts'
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
  const today = new Date().toISOString().slice(0, 10)
  if (await ctx.can('purchase.order.read')) {
    const orders = await ctx.queries.ask(ListPurchaseOrders, {})
    const href = ctx.url('orders.index')
    const late = orders.filter(
      (o) => o.status === 'confirmed' && o.receiptStatus !== 'full' && o.expectedDate && o.expectedDate < today
    )
    tiles.push(
      { title: 'Taslak siparişler', value: String(orders.filter((o) => o.status === 'draft').length), icon: 'ti ti-file-description', href: `${href}?status=draft` },
      { title: 'Onay bekleyen', value: String(orders.filter((o) => o.status === 'pending_approval').length), icon: 'ti ti-hourglass', href: `${href}?status=pending_approval` },
      { title: 'Açık siparişler', value: String(orders.filter((o) => o.status === 'confirmed').length), icon: 'ti ti-shopping-cart', href: `${href}?status=confirmed` },
      { title: 'Geciken teslimatlar', value: String(late.length), icon: 'ti ti-truck-delivery', href: `${href}?status=confirmed` }
    )
    links.push({ label: 'Satın alma siparişleri', href })
  }
  if (await ctx.can('purchase.supplier-price.read')) {
    const href = ctx.url('supplier-prices.index')
    const count = (await ctx.queries.ask(ListSupplierPrices, {})).length
    tiles.push({ title: 'Tedarikçi fiyatları', value: String(count), icon: 'ti ti-tag', href })
    links.push({ label: 'Tedarikçi fiyatları', href })
  }
  // atlas:tiles
  return respond.view('purchase::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
