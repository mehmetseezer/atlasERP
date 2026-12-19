/** Stok yönetimi · Depo çalışma alanı. Sevk/kabul kutucukları transfer dilimiyle gelir. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListLocations, ListWarehouses } from '../../../contracts/index.ts'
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
    tiles.push({ title: 'Etkin depolar', value: String(warehouses.length), icon: 'ti ti-building-warehouse', href: ctx.url('warehouses.index') })
    tiles.push({ title: 'İç lokasyonlar', value: String(locations.length), icon: 'ti ti-map-pin', href: ctx.url('locations.index') })
    links.push(
      { label: 'Depolar', href: ctx.url('warehouses.index') },
      { label: 'Lokasyonlar', href: ctx.url('locations.index') },
      { label: 'Stok ayarları', href: ctx.url('settings.show') }
    )
  }
  // atlas:tiles
  return respond.view('stock::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kurulum', links }] : [],
  })
}
