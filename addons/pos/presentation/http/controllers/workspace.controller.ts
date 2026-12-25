/** Perakende satış · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListCashiers, ListGiftCards, ListReceipts, ListRegisters, ListShifts, ListStores } from '../../../contracts/index.ts'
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
  if (await ctx.can('pos.store.read')) {
    const href = ctx.url('stores.index')
    const count = (await ctx.queries.ask(ListStores, {})).length
    tiles.push({ title: 'Mağazalar', value: String(count), icon: 'ti ti-building-store', href })
    links.push({ label: 'Mağazalar', href })
  }
  if (await ctx.can('pos.cashier.read')) {
    const href = ctx.url('cashiers.index')
    const count = (await ctx.queries.ask(ListCashiers, {})).length
    tiles.push({ title: 'Kasiyer yetkileri', value: String(count), icon: 'ti ti-user-check', href })
    links.push({ label: 'Kasiyer yetkileri', href })
  }
  if (await ctx.can('pos.register.read')) {
    const href = ctx.url('registers.index')
    const count = (await ctx.queries.ask(ListRegisters, {})).length
    tiles.push({ title: 'Kasalar ve ÖKC', value: String(count), icon: 'ti ti-device-desktop', href })
    links.push({ label: 'Kasalar ve ÖKC', href })
  }
  if (await ctx.can('pos.gift-card.read')) {
    const href = ctx.url('gift-cards.index')
    const count = (await ctx.queries.ask(ListGiftCards, {})).length
    tiles.push({ title: 'Hediye çekleri', value: String(count), icon: 'ti ti-gift', href })
    links.push({ label: 'Hediye çekleri', href })
  }
  if (await ctx.can('pos.shift.read')) {
    const href = ctx.url('shifts.index')
    const count = (await ctx.queries.ask(ListShifts, {})).length
    tiles.push({ title: 'Vardiyalar', value: String(count), icon: 'ti ti-clock', href })
    links.push({ label: 'Vardiyalar', href })
  }
  if (await ctx.can('pos.receipt.read')) {
    const href = ctx.url('receipts.index')
    const count = (await ctx.queries.ask(ListReceipts, {})).length
    tiles.push({ title: 'Fişler', value: String(count), icon: 'ti ti-receipt', href })
    links.push({ label: 'Fişler', href })
  }
  // atlas:tiles
  return respond.view('pos::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
