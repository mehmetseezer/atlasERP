/** Sabit kıymetler · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { __ } from '@atlas/kernel'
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
    tiles.push({ title: __('Kıymet sınıfları'), value: String(count), icon: 'ti ti-category', href })
    links.push({ label: __('Kıymet sınıfları'), href })
  }
  if (await ctx.can('assets.location.read')) {
    const href = ctx.url('locations.index')
    const count = (await ctx.queries.ask(ListLocations, {})).length
    tiles.push({ title: __('Yerler'), value: String(count), icon: 'ti ti-map-pin', href })
    links.push({ label: __('Yerler'), href })
  }
  if (await ctx.can('assets.asset.read')) {
    const href = ctx.url('assets.index')
    const assets = await ctx.queries.ask(ListAssets, {})
    const count = assets.filter((d) => d.status !== 'disposed').length
    const [today, soon] = [localDate(new Date()), localDate(new Date(Date.now() + 30 * 86_400_000))]
    const ending = assets.filter((d) => d.status !== 'disposed' && d.warrantyUntil && d.warrantyUntil >= today && d.warrantyUntil <= soon).length
    if (ending) alerts.push(__('{ending} kıymetin garantisi 30 gün içinde bitiyor.', { ending }))
    tiles.push({ title: __('Sabit kıymetler'), value: String(count), icon: 'ti ti-building-factory', href })
    links.push({ label: __('Sabit kıymetler'), href })
  }
  if (await ctx.can('assets.depreciation-run.read')) {
    const href = ctx.url('depreciation-runs.index')
    const period = localDate(new Date()).slice(0, 7)
    const run = (await ctx.queries.ask(ListDepreciationRuns, {})).find((d) => d.period === period)
    const value = !run ? __('Yapılmadı') : run.status === 'posted' ? __('Kesinleşti') : __('Taslak')
    tiles.push({ title: __('Bu ayın amortismanı'), value, icon: 'ti ti-calculator', href })
    links.push({ label: __('Amortisman çalıştırmaları'), href })
  }
  if (await ctx.can('assets.disposal.read')) {
    const href = ctx.url('disposals.index')
    const count = (await ctx.queries.ask(ListDisposals, {})).length
    tiles.push({ title: __('Elden çıkarmalar'), value: String(count), icon: 'ti ti-package-export', href })
    links.push({ label: __('Elden çıkarmalar'), href })
  }
  if (await ctx.can('assets.pending-acquisition.read')) {
    const href = ctx.url('pending-acquisitions.index')
    const open = (await ctx.queries.ask(ListPendingAcquisitions, {})).filter((d) => d.status === 'pending')
    tiles.push({ title: __('Bekleyen edinimler'), value: String(open.length), icon: 'ti ti-inbox', href })
    // İş kuralı 8: 30 günden uzun bekleyen edinim uyarılır.
    const limit = localDate(new Date(Date.now() - 30 * 86_400_000))
    const late = open.filter((d) => localDate(new Date(d.createdAt)) < limit).length
    if (late) alerts.push(__('{late} edinim 30 günden uzun süredir karta dönüştürülmeyi bekliyor.', { late }))
    links.push({ label: __('Bekleyen edinimler'), href })
  }
  if (await ctx.can('assets.overview-page.read')) links.push({ label: __('Sabit kıymet panosu'), href: ctx.url('pages.overview') })
  if (await ctx.can('assets.improvement.read')) {
    const href = ctx.url('improvements.index')
    const count = (await ctx.queries.ask(ListImprovements, {})).length
    tiles.push({ title: __('Değer artışları'), value: String(count), icon: 'ti ti-trending-up', href })
    links.push({ label: __('Değer artışları'), href })
  }
  if (await ctx.can('assets.revaluation.read')) {
    const href = ctx.url('revaluations.index')
    const count = (await ctx.queries.ask(ListRevaluations, {})).length
    tiles.push({ title: __('Yeniden değerlemeler'), value: String(count), icon: 'ti ti-trending-up', href })
    links.push({ label: __('Yeniden değerlemeler'), href })
  }
  if (await ctx.can('assets.transfer.read')) {
    const href = ctx.url('transfers.index')
    const count = (await ctx.queries.ask(ListTransfers, {})).length
    tiles.push({ title: __('Kıymet transferleri'), value: String(count), icon: 'ti ti-arrows-exchange', href })
    links.push({ label: __('Kıymet transferleri'), href })
  }
  if (await ctx.can('assets.count.read')) {
    const href = ctx.url('counts.index')
    const count = (await ctx.queries.ask(ListCounts, {})).length
    tiles.push({ title: __('Kıymet sayımları'), value: String(count), icon: 'ti ti-clipboard-check', href })
    links.push({ label: __('Kıymet sayımları'), href })
  }
  // atlas:tiles
  return respond.view('assets::workspace', {
    charts: (await ctx.can('assets.asset.report')) ? ctx.url('assets.report-list') : '',
    tiles,
    alerts,
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
