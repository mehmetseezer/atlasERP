/** Sabit kıymetler · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAssets, ListClasses, ListCounts, ListDepreciationRuns, ListDisposals, ListImprovements, ListLocations, ListPendingAcquisitions, ListRevaluations, ListTransfers } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const alerts: string[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('assets.asset-class.read')) {
    const href = ctx.url('classes.index')
    const count = (await ctx.queries.ask(ListClasses, {})).length
    tiles.push({ title: 'Kıymet sınıfları', value: String(count), icon: 'ti ti-category', href })
    links.push({ label: 'Kıymet sınıfları', href })
  }
  if (await ctx.can('assets.location.read')) {
    const href = ctx.url('locations.index')
    const count = (await ctx.queries.ask(ListLocations, {})).length
    tiles.push({ title: 'Yerler', value: String(count), icon: 'ti ti-map-pin', href })
    links.push({ label: 'Yerler', href })
  }
  if (await ctx.can('assets.asset.read')) {
    const href = ctx.url('assets.index')
    const assets = await ctx.queries.ask(ListAssets, {})
    const count = assets.filter((d) => d.status !== 'disposed').length
    const [today, soon] = [localDate(new Date()), localDate(new Date(Date.now() + 30 * 86_400_000))]
    const ending = assets.filter((d) => d.status !== 'disposed' && d.warrantyUntil && d.warrantyUntil >= today && d.warrantyUntil <= soon).length
    if (ending) alerts.push(`${ending} kıymetin garantisi 30 gün içinde bitiyor.`)
    tiles.push({ title: 'Sabit kıymetler', value: String(count), icon: 'ti ti-building-factory', href })
    links.push({ label: 'Sabit kıymetler', href })
  }
  if (await ctx.can('assets.depreciation-run.read')) {
    const href = ctx.url('depreciation-runs.index')
    const period = localDate(new Date()).slice(0, 7)
    const run = (await ctx.queries.ask(ListDepreciationRuns, {})).find((d) => d.period === period)
    const value = !run ? 'Yapılmadı' : run.status === 'posted' ? 'Kesinleşti' : 'Taslak'
    tiles.push({ title: 'Bu ayın amortismanı', value, icon: 'ti ti-calculator', href })
    links.push({ label: 'Amortisman çalıştırmaları', href })
  }
  if (await ctx.can('assets.disposal.read')) {
    const href = ctx.url('disposals.index')
    const count = (await ctx.queries.ask(ListDisposals, {})).length
    tiles.push({ title: 'Elden çıkarmalar', value: String(count), icon: 'ti ti-package-export', href })
    links.push({ label: 'Elden çıkarmalar', href })
  }
  if (await ctx.can('assets.pending-acquisition.read')) {
    const href = ctx.url('pending-acquisitions.index')
    const open = (await ctx.queries.ask(ListPendingAcquisitions, {})).filter((d) => d.status === 'pending')
    tiles.push({ title: 'Bekleyen edinimler', value: String(open.length), icon: 'ti ti-inbox', href })
    // İş kuralı 8: 30 günden uzun bekleyen edinim uyarılır.
    const limit = localDate(new Date(Date.now() - 30 * 86_400_000))
    const late = open.filter((d) => localDate(new Date(d.createdAt)) < limit).length
    if (late) alerts.push(`${late} edinim 30 günden uzun süredir karta dönüştürülmeyi bekliyor.`)
    links.push({ label: 'Bekleyen edinimler', href })
  }
  if (await ctx.can('assets.overview-page.read')) links.push({ label: 'Sabit kıymet panosu', href: ctx.url('pages.overview') })
  if (await ctx.can('assets.improvement.read')) {
    const href = ctx.url('improvements.index')
    const count = (await ctx.queries.ask(ListImprovements, {})).length
    tiles.push({ title: 'Değer artışları', value: String(count), icon: 'ti ti-trending-up', href })
    links.push({ label: 'Değer artışları', href })
  }
  if (await ctx.can('assets.revaluation.read')) {
    const href = ctx.url('revaluations.index')
    const count = (await ctx.queries.ask(ListRevaluations, {})).length
    tiles.push({ title: 'Yeniden değerlemeler', value: String(count), icon: 'ti ti-chart-arrows-vertical', href })
    links.push({ label: 'Yeniden değerlemeler', href })
  }
  if (await ctx.can('assets.transfer.read')) {
    const href = ctx.url('transfers.index')
    const count = (await ctx.queries.ask(ListTransfers, {})).length
    tiles.push({ title: 'Kıymet transferleri', value: String(count), icon: 'ti ti-transfer', href })
    links.push({ label: 'Kıymet transferleri', href })
  }
  if (await ctx.can('assets.count.read')) {
    const href = ctx.url('counts.index')
    const count = (await ctx.queries.ask(ListCounts, {})).length
    tiles.push({ title: 'Kıymet sayımları', value: String(count), icon: 'ti ti-clipboard-check', href })
    links.push({ label: 'Kıymet sayımları', href })
  }
  // atlas:tiles
  return respond.view('assets::workspace', {
    charts: (await ctx.can('assets.asset.report')) ? ctx.url('assets.report-list') : '',
    tiles,
    alerts,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
