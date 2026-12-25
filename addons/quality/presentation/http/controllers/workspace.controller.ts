/** Kalite · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAqlTables, ListCapaActions, ListCapas, ListInspections, ListInstruments, ListNcrTypes, ListNcrs, ListPlans } from '../../../contracts/index.ts'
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
  if (await ctx.can('quality.ncr-type.read')) {
    const href = ctx.url('ncr-types.index')
    const count = (await ctx.queries.ask(ListNcrTypes, {})).length
    tiles.push({ title: 'Uygunsuzluk türleri', value: String(count), icon: 'ti ti-tag', href })
    links.push({ label: 'Uygunsuzluk türleri', href })
  }
  if (await ctx.can('quality.aql-table.read')) {
    const href = ctx.url('aql-tables.index')
    const count = (await ctx.queries.ask(ListAqlTables, {})).length
    tiles.push({ title: 'AQL tabloları', value: String(count), icon: 'ti ti-table', href })
    links.push({ label: 'AQL tabloları', href })
  }
  if (await ctx.can('quality.instrument.read')) {
    const href = ctx.url('instruments.index')
    const count = (await ctx.queries.ask(ListInstruments, {})).length
    tiles.push({ title: 'Ölçüm aletleri', value: String(count), icon: 'ti ti-ruler-measure', href })
    links.push({ label: 'Ölçüm aletleri', href })
  }
  if (await ctx.can('quality.plan.read')) {
    const href = ctx.url('plans.index')
    const count = (await ctx.queries.ask(ListPlans, {})).length
    tiles.push({ title: 'Kontrol planları', value: String(count), icon: 'ti ti-clipboard-list', href })
    links.push({ label: 'Kontrol planları', href })
  }
  if (await ctx.can('quality.inspection.read')) {
    const href = ctx.url('inspections.index')
    const count = (await ctx.queries.ask(ListInspections, {})).length
    tiles.push({ title: 'Muayeneler', value: String(count), icon: 'ti ti-zoom-check', href })
    links.push({ label: 'Muayeneler', href })
  }
  if (await ctx.can('quality.capa.read')) {
    const href = ctx.url('capas.index')
    const count = (await ctx.queries.ask(ListCapas, {})).length
    tiles.push({ title: 'DÖF kayıtları', value: String(count), icon: 'ti ti-refresh-alert', href })
    links.push({ label: 'DÖF kayıtları', href })
  }
  if (await ctx.can('quality.capa-action.read')) {
    const href = ctx.url('capa-actions.index')
    const count = (await ctx.queries.ask(ListCapaActions, {})).length
    tiles.push({ title: 'DÖF aksiyonları', value: String(count), icon: 'ti ti-checkbox', href })
    links.push({ label: 'DÖF aksiyonları', href })
  }
  if (await ctx.can('quality.ncr.read')) {
    const href = ctx.url('ncrs.index')
    const count = (await ctx.queries.ask(ListNcrs, {})).length
    tiles.push({ title: 'Uygunsuzluklar', value: String(count), icon: 'ti ti-alert-octagon', href })
    links.push({ label: 'Uygunsuzluklar', href })
  }
  // atlas:tiles
  return respond.view('quality::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
